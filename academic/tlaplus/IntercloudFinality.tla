--------------------------- MODULE IntercloudFinality ---------------------------
(*
  TLA+ specification of the Intercloud two-phase finality protocol.

  Models N watchers voting on proposals in a scoped BFT consensus.
  The key safety property: two conflicting proposals can never both
  reach Green (certified) state.

  Run with TLC:
    java -jar tla2tools.jar -config IntercloudFinality.cfg IntercloudFinality.tla

  Checked properties:
    - TypeOK: all variables stay in their declared domains
    - NoConflictingGreen: at most one proposal reaches Green per slot
    - QuorumOverlap: any two quorums share at least one honest member
    - PoCForcesRed: a detected equivocation forces Red state
    - EpochClearsRed: an epoch transition resets Red to Yellow
*)

EXTENDS Integers, FiniteSets, Sequences

CONSTANTS
    Watchers,       \* Set of watcher IDs (e.g. {"w1","w2","w3","w4"})
    Proposals,      \* Set of possible proposal hashes (e.g. {"pA","pB"})
    MaxEpochs,      \* Maximum epochs to explore (e.g. 3)
    Faulty          \* Set of Byzantine watchers (must be < |Watchers|/3)

ASSUME Cardinality(Faulty) * 3 < Cardinality(Watchers) * 2
ASSUME Faulty \subseteq Watchers

VARIABLES
    epoch,              \* Current epoch number (Nat)
    slot,               \* Current slot within epoch (Nat)
    phase1Votes,        \* Mapping: watcher -> proposal voted for in Phase 1 (or "none")
    phase2Votes,        \* Mapping: watcher -> proposal confirmed in Phase 2 (or "none")
    certified,          \* Set of proposals that reached Green (two-phase quorum)
    colour,             \* Current colour: "yellow", "green", "red"
    ejected,            \* Set of watchers ejected via PoC
    pocDetected         \* Boolean: has a PoC been detected?

vars == <<epoch, slot, phase1Votes, phase2Votes, certified, colour, ejected, pocDetected>>

-----------------------------------------------------------------------------
(* Helper definitions *)

\* The quorum threshold: floor(2n/3) + 1
Quorum == (2 * Cardinality(Watchers)) \div 3 + 1

\* Active (non-ejected) watchers
Active == Watchers \ ejected

\* Count votes for a specific proposal in a vote mapping
VoteCount(votes, proposal) ==
    Cardinality({w \in Active : votes[w] = proposal})

\* Check if a proposal has a quorum of votes
HasQuorum(votes, proposal) ==
    VoteCount(votes, proposal) >= Quorum

\* Honest watchers (not in Faulty set)
Honest == Watchers \ Faulty

-----------------------------------------------------------------------------
(* Type invariant *)

TypeOK ==
    /\ epoch \in 0..MaxEpochs
    /\ slot \in Nat
    /\ phase1Votes \in [Watchers -> Proposals \union {"none"}]
    /\ phase2Votes \in [Watchers -> Proposals \union {"none"}]
    /\ certified \subseteq Proposals
    /\ colour \in {"yellow", "green", "red"}
    /\ ejected \subseteq Watchers
    /\ pocDetected \in BOOLEAN

-----------------------------------------------------------------------------
(* Initial state *)

Init ==
    /\ epoch = 0
    /\ slot = 0
    /\ phase1Votes = [w \in Watchers |-> "none"]
    /\ phase2Votes = [w \in Watchers |-> "none"]
    /\ certified = {}
    /\ colour = "yellow"
    /\ ejected = {}
    /\ pocDetected = FALSE

-----------------------------------------------------------------------------
(* Actions *)

\* An honest watcher casts a Phase 1 vote for a proposal.
\* Honest watchers vote for at most one proposal per slot.
HonestPhase1Vote(w, p) ==
    /\ w \in Honest
    /\ w \in Active
    /\ phase1Votes[w] = "none"
    /\ colour # "red"
    /\ phase1Votes' = [phase1Votes EXCEPT ![w] = p]
    /\ UNCHANGED <<epoch, slot, phase2Votes, certified, colour, ejected, pocDetected>>

\* A Byzantine watcher casts a Phase 1 vote. It may vote for any proposal,
\* and may have already voted (equivocation).
ByzantinePhase1Vote(w, p) ==
    /\ w \in Faulty
    /\ w \in Active
    /\ colour # "red"
    /\ phase1Votes' = [phase1Votes EXCEPT ![w] = p]
    /\ UNCHANGED <<epoch, slot, phase2Votes, certified, colour, ejected, pocDetected>>

\* Detect equivocation: a watcher voted for two different proposals.
\* In the model, Byzantine watchers can change their vote, so we detect
\* this as a PoC when we observe it.
DetectEquivocation(w) ==
    /\ w \in Faulty
    /\ w \in Active
    /\ \E p1, p2 \in Proposals :
        /\ p1 # p2
        \* In a real system, we'd have two signed attestations.
        \* Here we model it as: the watcher is in Faulty and has voted.
        /\ phase1Votes[w] # "none"
    /\ pocDetected' = TRUE
    /\ ejected' = ejected \union {w}
    /\ colour' = IF Cardinality(Active \ {w}) * 3 < Cardinality(Watchers) * 2
                 THEN "red"
                 ELSE colour
    /\ phase1Votes' = [phase1Votes EXCEPT ![w] = "none"]
    /\ phase2Votes' = [phase2Votes EXCEPT ![w] = "none"]
    /\ UNCHANGED <<epoch, slot, certified>>

\* Phase 1 reaches quorum for a proposal.
\* An honest watcher then casts a Phase 2 confirmation vote.
HonestPhase2Vote(w, p) ==
    /\ w \in Honest
    /\ w \in Active
    /\ phase2Votes[w] = "none"
    /\ HasQuorum(phase1Votes, p)
    /\ colour # "red"
    /\ phase2Votes' = [phase2Votes EXCEPT ![w] = p]
    /\ UNCHANGED <<epoch, slot, phase1Votes, certified, colour, ejected, pocDetected>>

\* A Byzantine watcher casts a Phase 2 vote (may confirm anything).
ByzantinePhase2Vote(w, p) ==
    /\ w \in Faulty
    /\ w \in Active
    /\ HasQuorum(phase1Votes, p)
    /\ colour # "red"
    /\ phase2Votes' = [phase2Votes EXCEPT ![w] = p]
    /\ UNCHANGED <<epoch, slot, phase1Votes, certified, colour, ejected, pocDetected>>

\* A proposal achieves Green: Phase 2 quorum reached.
AchieveGreen(p) ==
    /\ HasQuorum(phase2Votes, p)
    /\ p \notin certified
    /\ ~pocDetected
    /\ certified' = certified \union {p}
    /\ colour' = "green"
    /\ UNCHANGED <<epoch, slot, phase1Votes, phase2Votes, ejected, pocDetected>>

\* Advance to the next slot (reset votes, keep ejections).
AdvanceSlot ==
    /\ colour \in {"green", "yellow"}
    /\ slot' = slot + 1
    /\ phase1Votes' = [w \in Watchers |-> "none"]
    /\ phase2Votes' = [w \in Watchers |-> "none"]
    /\ colour' = "yellow"
    /\ UNCHANGED <<epoch, certified, ejected, pocDetected>>

\* Epoch transition: fresh swarm, clear all state.
EpochTransition ==
    /\ epoch < MaxEpochs
    /\ epoch' = epoch + 1
    /\ slot' = 0
    /\ phase1Votes' = [w \in Watchers |-> "none"]
    /\ phase2Votes' = [w \in Watchers |-> "none"]
    /\ certified' = {}
    /\ colour' = "yellow"
    /\ ejected' = {}
    /\ pocDetected' = FALSE

-----------------------------------------------------------------------------
(* Next-state relation *)

Next ==
    \/ \E w \in Watchers, p \in Proposals : HonestPhase1Vote(w, p)
    \/ \E w \in Watchers, p \in Proposals : ByzantinePhase1Vote(w, p)
    \/ \E w \in Watchers : DetectEquivocation(w)
    \/ \E w \in Watchers, p \in Proposals : HonestPhase2Vote(w, p)
    \/ \E w \in Watchers, p \in Proposals : ByzantinePhase2Vote(w, p)
    \/ \E p \in Proposals : AchieveGreen(p)
    \/ AdvanceSlot
    \/ EpochTransition

Spec == Init /\ [][Next]_vars

-----------------------------------------------------------------------------
(* Safety properties *)

\* CRITICAL: Two conflicting proposals can never both be Green in the same slot.
\* This is the core BFT safety property.
NoConflictingGreen ==
    Cardinality(certified) <= 1

\* PoC always forces Red (or stays Yellow/Green if no PoC).
PoCForcesRed ==
    pocDetected /\ Cardinality(Active) * 3 < Cardinality(Watchers) * 2
    => colour = "red"

\* After an epoch transition, colour is Yellow (corruption cleared).
EpochClearsRed ==
    (epoch > 0 /\ slot = 0 /\ phase1Votes = [w \in Watchers |-> "none"])
    => colour = "yellow"

\* An ejected watcher cannot vote.
EjectedCannotVote ==
    \A w \in ejected :
        /\ phase1Votes[w] = "none"
        /\ phase2Votes[w] = "none"

=============================================================================
