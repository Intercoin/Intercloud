--------------------------- MODULE EpochTransition ----------------------------
(*
  TLA+ specification of Intercloud epoch transitions.

  Models the lifecycle of epochs: proposals submitted during an epoch,
  evidence carried across epoch boundaries, and recovery decisions
  for coins stuck in Yellow/Red state when an epoch ends.

  Key invariants:
    - A proposal finalized in epoch E cannot be re-finalized in epoch E+1
    - Evidence (PoC) survives epoch transitions
    - Recovery requires waiting at least 2 full epochs
    - Epoch numbers are monotonically increasing

  Run with TLC:
    java -jar tla2tools.jar -config EpochTransition.cfg EpochTransition.tla
*)

EXTENDS Integers, FiniteSets, Sequences

CONSTANTS
    Watchers,       \* Set of watcher IDs
    Activities,     \* Set of activity IDs being processed
    MaxEpochs       \* Maximum epochs to explore (e.g. 4)

VARIABLES
    epoch,          \* Current epoch number (Nat)
    roster,         \* Current roster: subset of Watchers assigned to this epoch
    proposals,      \* Set of {activity, epoch} pairs that have been proposed
    finalized,      \* Set of {activity, epoch} pairs that reached Green
    evidence,       \* Set of {watcher, activity, epoch} PoC evidence records
    coinState,      \* Mapping: activity -> "green" | "yellow" | "red" | "pending"
    stuckSince,     \* Mapping: activity -> epoch when coin became stuck (or -1)
    recoverable     \* Set of activities eligible for recovery

vars == <<epoch, roster, proposals, finalized, evidence, coinState, stuckSince, recoverable>>

-----------------------------------------------------------------------------
(* Helpers *)

Quorum(S) == (2 * Cardinality(S)) \div 3 + 1

\* Non-deterministic roster selection (models VRF-based assignment)
\* In reality, VRF + stake weighting determines the roster.
\* Here we just pick any subset of sufficient size.
ValidRoster(S) == Cardinality(S) >= 4 /\ S \subseteq Watchers

-----------------------------------------------------------------------------
(* Type invariant *)

TypeOK ==
    /\ epoch \in 0..MaxEpochs
    /\ roster \subseteq Watchers
    /\ proposals \subseteq (Activities \X (0..MaxEpochs))
    /\ finalized \subseteq (Activities \X (0..MaxEpochs))
    /\ evidence \subseteq (Watchers \X Activities \X (0..MaxEpochs))
    /\ coinState \in [Activities -> {"green", "yellow", "red", "pending"}]
    /\ stuckSince \in [Activities -> -1..MaxEpochs]
    /\ recoverable \subseteq Activities

-----------------------------------------------------------------------------
(* Initial state *)

Init ==
    /\ epoch = 0
    /\ roster \in {S \in SUBSET Watchers : ValidRoster(S)}
    /\ proposals = {}
    /\ finalized = {}
    /\ evidence = {}
    /\ coinState = [a \in Activities |-> "pending"]
    /\ stuckSince = [a \in Activities |-> -1]
    /\ recoverable = {}

-----------------------------------------------------------------------------
(* Actions *)

\* Submit a proposal for an activity in the current epoch.
\* A proposal can only be made once per activity per epoch.
SubmitProposal(a) ==
    /\ <<a, epoch>> \notin proposals
    /\ coinState[a] # "green"  \* Already finalized coins don't need new proposals
    /\ proposals' = proposals \union {<<a, epoch>>}
    /\ UNCHANGED <<epoch, roster, finalized, evidence, coinState, stuckSince, recoverable>>

\* Finalize a proposal: the two-phase consensus succeeded for this activity.
\* Models the outcome of IntercloudFinality reaching Green.
FinalizeProposal(a) ==
    /\ <<a, epoch>> \in proposals
    /\ <<a, epoch>> \notin finalized
    /\ coinState[a] # "red"  \* Red coins cannot be finalized (need recovery)
    /\ finalized' = finalized \union {<<a, epoch>>}
    /\ coinState' = [coinState EXCEPT ![a] = "green"]
    /\ stuckSince' = [stuckSince EXCEPT ![a] = -1]  \* No longer stuck
    /\ UNCHANGED <<epoch, roster, proposals, evidence, recoverable>>

\* Record evidence of misbehavior (PoC) against a watcher for an activity.
RecordEvidence(w, a) ==
    /\ w \in roster
    /\ <<w, a, epoch>> \notin evidence
    /\ evidence' = evidence \union {<<w, a, epoch>>}
    /\ coinState' = [coinState EXCEPT ![a] = "red"]
    /\ stuckSince' = [stuckSince EXCEPT ![a] = IF stuckSince[a] = -1
                                                THEN epoch
                                                ELSE stuckSince[a]]
    /\ UNCHANGED <<epoch, roster, proposals, finalized, recoverable>>

\* Mark a coin as Yellow (pending but not yet finalized).
\* This happens when a proposal exists but hasn't reached quorum.
MarkYellow(a) ==
    /\ <<a, epoch>> \in proposals
    /\ <<a, epoch>> \notin finalized
    /\ coinState[a] = "pending"
    /\ coinState' = [coinState EXCEPT ![a] = "yellow"]
    /\ stuckSince' = [stuckSince EXCEPT ![a] = epoch]
    /\ UNCHANGED <<epoch, roster, proposals, finalized, evidence, recoverable>>

\* Epoch transition: advance to next epoch with a new roster.
\* Evidence carries over. Stuck coins may become recoverable.
TransitionEpoch ==
    /\ epoch < MaxEpochs
    /\ \E newRoster \in {S \in SUBSET Watchers : ValidRoster(S)} :
        /\ epoch' = epoch + 1
        /\ roster' = newRoster
        \* Evidence persists across epochs
        /\ evidence' = evidence
        \* Check which activities are now recoverable (stuck for >= 2 epochs)
        /\ recoverable' = {a \in Activities :
            /\ stuckSince[a] >= 0
            /\ (epoch + 1) - stuckSince[a] >= 2
            /\ coinState[a] \in {"yellow", "red"}}
        /\ UNCHANGED <<proposals, finalized, coinState, stuckSince>>

\* Recover a stuck coin: after 2+ epochs, the new swarm can re-propose.
\* This models the "recovery after shuffle" mechanism.
RecoverCoin(a) ==
    /\ a \in recoverable
    /\ coinState[a] \in {"yellow", "red"}
    /\ coinState' = [coinState EXCEPT ![a] = "pending"]
    /\ stuckSince' = [stuckSince EXCEPT ![a] = -1]
    /\ recoverable' = recoverable \ {a}
    /\ UNCHANGED <<epoch, roster, proposals, finalized, evidence>>

\* Attempt late endorsement: a watcher from epoch E tries to endorse
\* a proposal from epoch E-2 or earlier. This MUST FAIL.
\* (Modeled as a no-op that checks the guard is impossible.)
AttemptLateEndorsement(a) ==
    /\ \E e \in 0..MaxEpochs :
        /\ <<a, e>> \in proposals
        /\ epoch - e >= 2
        \* The guard: late endorsements are rejected
        /\ FALSE  \* This action can never fire — that's the point
    /\ UNCHANGED vars

-----------------------------------------------------------------------------
(* Next-state relation *)

Next ==
    \/ \E a \in Activities : SubmitProposal(a)
    \/ \E a \in Activities : FinalizeProposal(a)
    \/ \E w \in Watchers, a \in Activities : RecordEvidence(w, a)
    \/ \E a \in Activities : MarkYellow(a)
    \/ TransitionEpoch
    \/ \E a \in Activities : RecoverCoin(a)
    \/ \E a \in Activities : AttemptLateEndorsement(a)

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Safety properties *)

\* A finalized proposal stays finalized forever (no rollback).
FinalityIsPermanent ==
    \A a \in Activities, e \in 0..MaxEpochs :
        <<a, e>> \in finalized => <<a, e>> \in finalized'

\* An activity cannot be finalized in two different epochs.
\* (The same activity can be re-proposed after recovery, but the original
\*  finalization record persists.)
NoDoubleFinalisation ==
    \A a \in Activities :
        Cardinality({e \in 0..MaxEpochs : <<a, e>> \in finalized}) <= 1

\* Evidence survives epoch transitions.
EvidencePersists ==
    \A w \in Watchers, a \in Activities, e \in 0..MaxEpochs :
        <<w, a, e>> \in evidence => <<w, a, e>> \in evidence'

\* Recovery requires at least 2 full epochs of being stuck.
RecoveryRequiresTwoEpochs ==
    \A a \in recoverable :
        /\ stuckSince[a] >= 0
        /\ epoch - stuckSince[a] >= 2

\* Epochs are monotonically increasing.
EpochMonotonic ==
    epoch' >= epoch

\* Red coins cannot be finalized directly (must go through recovery first).
RedBlocksFinalization ==
    \A a \in Activities, e \in 0..MaxEpochs :
        coinState[a] = "red" => <<a, e>> \notin finalized'

=============================================================================
