--------------------------- MODULE CoordinatorRecovery -------------------------
(*
  TLA+ specification of the Intercloud coordinator crash recovery protocol.

  The coordinator receives signed attestations, writes them to a durable
  journal (SQLite WAL), and issues certificates. This spec models:
    - Coordinator crash at any point during certification
    - Recovery from the WAL journal
    - Exactly-once certification guarantee
    - No lost attestations after crash

  Run with TLC:
    java -jar tla2tools.jar -config CoordinatorRecovery.cfg CoordinatorRecovery.tla
*)

EXTENDS Integers, FiniteSets, Sequences

CONSTANTS
    Watchers,       \* Set of watcher IDs
    Proposals,      \* Set of possible proposal hashes
    MaxCrashes      \* Maximum number of crashes to explore (e.g. 3)

VARIABLES
    \* Coordinator state
    coordState,     \* "running" | "crashed" | "recovering"
    crashCount,     \* Number of crashes so far
    inbox,          \* Set of received attestations: {watcher, proposal, phase}
    journal,        \* Durable journal (survives crash): sequence of journal entries
    certificates,   \* Set of issued certificates: {proposal, phase}
    pendingCert,    \* Certificate being prepared but not yet journaled

    \* Watcher state (simplified)
    sent,           \* Set of attestations watchers have sent: {watcher, proposal, phase}
    received        \* Set of certificates watchers have received

vars == <<coordState, crashCount, inbox, journal, certificates, pendingCert, sent, received>>

-----------------------------------------------------------------------------
(* Types *)

Attestation == [watcher: Watchers, proposal: Proposals, phase: {1, 2}]
JournalEntry == [type: {"attest", "cert_start", "cert_complete"},
                 data: Attestation \union [proposal: Proposals, phase: {1, 2}]]

Quorum == (2 * Cardinality(Watchers)) \div 3 + 1

-----------------------------------------------------------------------------
(* Type invariant *)

TypeOK ==
    /\ coordState \in {"running", "crashed", "recovering"}
    /\ crashCount \in 0..MaxCrashes
    /\ inbox \subseteq (Watchers \X Proposals \X {1, 2})
    /\ certificates \subseteq (Proposals \X {1, 2})
    /\ pendingCert \subseteq (Proposals \X {1, 2})
    /\ sent \subseteq (Watchers \X Proposals \X {1, 2})
    /\ received \subseteq (Proposals \X {1, 2})

-----------------------------------------------------------------------------
(* Helpers *)

\* Count attestations for a proposal in a given phase
AttestCount(prop, phase) ==
    Cardinality({w \in Watchers : <<w, prop, phase>> \in inbox})

\* Check if a proposal has quorum in a phase
HasPhaseQuorum(prop, phase) ==
    AttestCount(prop, phase) >= Quorum

\* Attestations in the journal (survive crash)
JournaledAttestations ==
    {<<e.data.watcher, e.data.proposal, e.data.phase>> :
        e \in {journal[i] : i \in 1..Len(journal)} :
        e.type = "attest"}

\* Completed certificates in the journal
JournaledCertificates ==
    {<<e.data.proposal, e.data.phase>> :
        e \in {journal[i] : i \in 1..Len(journal)} :
        e.type = "cert_complete"}

-----------------------------------------------------------------------------
(* Initial state *)

Init ==
    /\ coordState = "running"
    /\ crashCount = 0
    /\ inbox = {}
    /\ journal = <<>>
    /\ certificates = {}
    /\ pendingCert = {}
    /\ sent = {}
    /\ received = {}

-----------------------------------------------------------------------------
(* Actions *)

\* A watcher sends an attestation to the coordinator.
SendAttestation(w, p, phase) ==
    /\ <<w, p, phase>> \notin sent
    /\ coordState = "running"
    /\ sent' = sent \union {<<w, p, phase>>}
    /\ UNCHANGED <<coordState, crashCount, inbox, journal, certificates,
                   pendingCert, received>>

\* The coordinator receives and journals an attestation.
\* The attestation is written to the WAL before being added to in-memory state.
ReceiveAttestation(w, p, phase) ==
    /\ coordState = "running"
    /\ <<w, p, phase>> \in sent
    /\ <<w, p, phase>> \notin inbox
    /\ journal' = Append(journal, [type |-> "attest",
                                   data |-> [watcher |-> w,
                                             proposal |-> p,
                                             phase |-> phase]])
    /\ inbox' = inbox \union {<<w, p, phase>>}
    /\ UNCHANGED <<coordState, crashCount, certificates, pendingCert,
                   sent, received>>

\* The coordinator begins preparing a certificate (quorum reached).
\* This writes a "cert_start" record to the journal.
BeginCertification(p, phase) ==
    /\ coordState = "running"
    /\ HasPhaseQuorum(p, phase)
    /\ <<p, phase>> \notin certificates
    /\ <<p, phase>> \notin pendingCert
    /\ journal' = Append(journal, [type |-> "cert_start",
                                   data |-> [proposal |-> p,
                                             phase |-> phase]])
    /\ pendingCert' = pendingCert \union {<<p, phase>>}
    /\ UNCHANGED <<coordState, crashCount, inbox, certificates, sent, received>>

\* The coordinator completes certification and distributes the certificate.
\* This writes a "cert_complete" record to the journal.
CompleteCertification(p, phase) ==
    /\ coordState = "running"
    /\ <<p, phase>> \in pendingCert
    /\ <<p, phase>> \notin certificates
    /\ journal' = Append(journal, [type |-> "cert_complete",
                                   data |-> [proposal |-> p,
                                             phase |-> phase]])
    /\ certificates' = certificates \union {<<p, phase>>}
    /\ pendingCert' = pendingCert \ {<<p, phase>>}
    /\ UNCHANGED <<coordState, crashCount, inbox, sent, received>>

\* A watcher receives a certificate from the coordinator.
ReceiveCertificate(p, phase) ==
    /\ <<p, phase>> \in certificates
    /\ <<p, phase>> \notin received
    /\ received' = received \union {<<p, phase>>}
    /\ UNCHANGED <<coordState, crashCount, inbox, journal, certificates,
                   pendingCert, sent>>

\* CRASH: The coordinator crashes.
\* In-memory state (inbox, pendingCert) is lost.
\* The journal survives.
CoordinatorCrash ==
    /\ coordState = "running"
    /\ crashCount < MaxCrashes
    /\ coordState' = "crashed"
    /\ crashCount' = crashCount + 1
    \* In-memory state is lost
    /\ inbox' = {}
    /\ certificates' = {}
    /\ pendingCert' = {}
    /\ UNCHANGED <<journal, sent, received>>

\* RECOVERY: The coordinator recovers by replaying the journal.
\* It rebuilds inbox and certificates from the WAL.
CoordinatorRecover ==
    /\ coordState = "crashed"
    /\ coordState' = "recovering"
    \* Replay journal to rebuild state
    /\ inbox' = {<<journal[i].data.watcher,
                   journal[i].data.proposal,
                   journal[i].data.phase>> :
                 i \in {j \in 1..Len(journal) : journal[j].type = "attest"}}
    /\ certificates' = {<<journal[i].data.proposal,
                          journal[i].data.phase>> :
                        i \in {j \in 1..Len(journal) : journal[j].type = "cert_complete"}}
    \* Pending certs that started but didn't complete need re-certification
    /\ pendingCert' = {<<journal[i].data.proposal,
                         journal[i].data.phase>> :
                       i \in {j \in 1..Len(journal) : journal[j].type = "cert_start"}}
                      \
                      {<<journal[i].data.proposal,
                         journal[i].data.phase>> :
                       i \in {j \in 1..Len(journal) : journal[j].type = "cert_complete"}}
    /\ UNCHANGED <<crashCount, journal, sent, received>>

\* Transition from recovering to running.
ResumeOperations ==
    /\ coordState = "recovering"
    /\ coordState' = "running"
    /\ UNCHANGED <<crashCount, inbox, journal, certificates, pendingCert,
                   sent, received>>

-----------------------------------------------------------------------------
(* Next-state relation *)

Next ==
    \/ \E w \in Watchers, p \in Proposals, ph \in {1, 2} :
        SendAttestation(w, p, ph)
    \/ \E w \in Watchers, p \in Proposals, ph \in {1, 2} :
        ReceiveAttestation(w, p, ph)
    \/ \E p \in Proposals, ph \in {1, 2} :
        BeginCertification(p, ph)
    \/ \E p \in Proposals, ph \in {1, 2} :
        CompleteCertification(p, ph)
    \/ \E p \in Proposals, ph \in {1, 2} :
        ReceiveCertificate(p, ph)
    \/ CoordinatorCrash
    \/ CoordinatorRecover
    \/ ResumeOperations

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Safety properties *)

\* CRITICAL: A certificate, once completed, is never lost — even across crashes.
\* After recovery, every previously completed certificate is restored.
CertificatesNeverLost ==
    coordState = "running" =>
        \A p \in Proposals, ph \in {1, 2} :
            \E i \in 1..Len(journal) :
                /\ journal[i].type = "cert_complete"
                /\ journal[i].data.proposal = p
                /\ journal[i].data.phase = ph
            => <<p, ph>> \in certificates

\* No duplicate certificates: a proposal+phase pair gets at most one certificate.
NoDuplicateCertificates ==
    \A p \in Proposals, ph \in {1, 2} :
        Cardinality({i \in 1..Len(journal) :
            /\ journal[i].type = "cert_complete"
            /\ journal[i].data.proposal = p
            /\ journal[i].data.phase = ph}) <= 1

\* Attestations are never lost after being journaled.
AttestationsNeverLost ==
    coordState = "running" =>
        \A w \in Watchers, p \in Proposals, ph \in {1, 2} :
            \E i \in 1..Len(journal) :
                /\ journal[i].type = "attest"
                /\ journal[i].data.watcher = w
                /\ journal[i].data.proposal = p
                /\ journal[i].data.phase = ph
            => <<w, p, ph>> \in inbox

\* A certificate is only issued if quorum was reached (even after crash).
CertificateRequiresQuorum ==
    \A p \in Proposals, ph \in {1, 2} :
        <<p, ph>> \in certificates =>
            Cardinality({w \in Watchers : <<w, p, ph>> \in inbox}) >= Quorum

\* The journal only grows (append-only).
JournalAppendOnly ==
    Len(journal') >= Len(journal)

\* What watchers received was actually certified.
ReceivedImpliesCertified ==
    \A p \in Proposals, ph \in {1, 2} :
        <<p, ph>> \in received =>
            \E i \in 1..Len(journal) :
                /\ journal[i].type = "cert_complete"
                /\ journal[i].data.proposal = p
                /\ journal[i].data.phase = ph

=============================================================================
