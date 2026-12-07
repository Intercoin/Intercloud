// Lean compiler output
// Module: Main
// Imports: Init Intercloud.Basic
#include <lean/lean.h>
#if defined(__clang__)
#pragma clang diagnostic ignored "-Wunused-parameter"
#pragma clang diagnostic ignored "-Wunused-label"
#elif defined(__GNUC__) && !defined(__CLANG__)
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wunused-label"
#pragma GCC diagnostic ignored "-Wunused-but-set-variable"
#endif
#ifdef __cplusplus
extern "C" {
#endif
LEAN_EXPORT lean_object* _lean_main(lean_object*);
static lean_object* l_main___closed__10;
static lean_object* l_main___closed__19;
static lean_object* l_main___closed__21;
static lean_object* l_main___closed__3;
static lean_object* l_main___closed__12;
static lean_object* l_main___closed__28;
static lean_object* l_main___closed__20;
lean_object* l_IO_println___at_Lean_instEval___spec__1(lean_object*, lean_object*);
static lean_object* l_main___closed__16;
static lean_object* l_main___closed__11;
static lean_object* l_main___closed__30;
static lean_object* l_main___closed__13;
static lean_object* l_main___closed__14;
static lean_object* l_main___closed__1;
static lean_object* l_main___closed__25;
static lean_object* l_main___closed__5;
static lean_object* l_main___closed__29;
static lean_object* l_main___closed__27;
static lean_object* l_main___closed__4;
static lean_object* l_main___closed__15;
static lean_object* l_main___closed__26;
static lean_object* l_main___closed__17;
static lean_object* l_main___closed__9;
static lean_object* l_main___closed__6;
static lean_object* l_main___closed__31;
static lean_object* l_main___closed__8;
static lean_object* l_main___closed__23;
static lean_object* l_main___closed__7;
static lean_object* l_main___closed__24;
static lean_object* l_main___closed__22;
static lean_object* l_main___closed__2;
static lean_object* l_main___closed__18;
static lean_object* _init_l_main___closed__1() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("Intercloud Formal Verification", 30, 30);
return x_1;
}
}
static lean_object* _init_l_main___closed__2() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("==============================", 30, 30);
return x_1;
}
}
static lean_object* _init_l_main___closed__3() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("", 0, 0);
return x_1;
}
}
static lean_object* _init_l_main___closed__4() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("Verified Theorems:", 18, 18);
return x_1;
}
}
static lean_object* _init_l_main___closed__5() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Core Properties:", 18, 18);
return x_1;
}
}
static lean_object* _init_l_main___closed__6() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • zeroSumTransfer: Total Intercoin conserved in transfers", 63, 61);
return x_1;
}
}
static lean_object* _init_l_main___closed__7() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • intercoinNonNegative: Balances never go negative", 56, 54);
return x_1;
}
}
static lean_object* _init_l_main___closed__8() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Swarm Security:", 17, 17);
return x_1;
}
}
static lean_object* _init_l_main___closed__9() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • supermajoritiesOverlap: Any two 2/3 sets share members", 62, 60);
return x_1;
}
}
static lean_object* _init_l_main___closed__10() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • vrfDeterministic: Swarm assignment is deterministic (no self-selection)", 79, 77);
return x_1;
}
}
static lean_object* _init_l_main___closed__11() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • swarmSelfHeals: Swarm recovers if <1/3 corrupt kicked", 61, 59);
return x_1;
}
}
static lean_object* _init_l_main___closed__12() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • electionDeterministic: Leader election is deterministic", 63, 61);
return x_1;
}
}
static lean_object* _init_l_main___closed__13() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Conflict Detection:", 21, 21);
return x_1;
}
}
static lean_object* _init_l_main___closed__14() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • conflictingFormsPoC: Two different hashes = Proof of Corruption", 71, 69);
return x_1;
}
}
static lean_object* _init_l_main___closed__15() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • pocForcesRed: PoC detection forces Red state", 52, 50);
return x_1;
}
}
static lean_object* _init_l_main___closed__16() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • noPocNotRed: No PoC means not Red", 41, 39);
return x_1;
}
}
static lean_object* _init_l_main___closed__17() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Perfect Storm:", 16, 16);
return x_1;
}
}
static lean_object* _init_l_main___closed__18() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • noDisagreementIfBothFalse: Safe if swarm honest AND not eclipsed", 72, 70);
return x_1;
}
}
static lean_object* _init_l_main___closed__19() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • perfectStormRequiresBoth: Disagreement needs BOTH conditions", 68, 66);
return x_1;
}
}
static lean_object* _init_l_main___closed__20() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Accountability:", 17, 17);
return x_1;
}
}
static lean_object* _init_l_main___closed__21() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • transitiveKnowledge: Knowledge propagates through gossip", 64, 62);
return x_1;
}
}
static lean_object* _init_l_main___closed__22() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • inconsistentChainsAreFraud: Conflicting knowledge chains = fraud", 72, 70);
return x_1;
}
}
static lean_object* _init_l_main___closed__23() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Self-Healing:", 15, 15);
return x_1;
}
}
static lean_object* _init_l_main___closed__24() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • epochClearsCorruption: Fresh state after shuffle is never Red", 69, 67);
return x_1;
}
}
static lean_object* _init_l_main___closed__25() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Fee Structure:", 16, 16);
return x_1;
}
}
static lean_object* _init_l_main___closed__26() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • conflictMeansBothFail: Conflicting InterActions both rejected", 69, 67);
return x_1;
}
}
static lean_object* _init_l_main___closed__27() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • noFreeSpam: Failed transactions still pay fees", 54, 52);
return x_1;
}
}
static lean_object* _init_l_main___closed__28() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("  Denominations:", 16, 16);
return x_1;
}
}
static lean_object* _init_l_main___closed__29() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • exactChange: Any amount representable with power-of-2 coins", 67, 65);
return x_1;
}
}
static lean_object* _init_l_main___closed__30() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("    • minSwarmSize: Swarm size ≥ 35 always", 46, 42);
return x_1;
}
}
static lean_object* _init_l_main___closed__31() {
_start:
{
lean_object* x_1; 
x_1 = lean_mk_string_unchecked("All proofs verified. See Intercloud/Basic.lean", 46, 46);
return x_1;
}
}
LEAN_EXPORT lean_object* _lean_main(lean_object* x_1) {
_start:
{
lean_object* x_2; lean_object* x_3; 
x_2 = l_main___closed__1;
x_3 = l_IO_println___at_Lean_instEval___spec__1(x_2, x_1);
if (lean_obj_tag(x_3) == 0)
{
lean_object* x_4; lean_object* x_5; lean_object* x_6; 
x_4 = lean_ctor_get(x_3, 1);
lean_inc(x_4);
lean_dec(x_3);
x_5 = l_main___closed__2;
x_6 = l_IO_println___at_Lean_instEval___spec__1(x_5, x_4);
if (lean_obj_tag(x_6) == 0)
{
lean_object* x_7; lean_object* x_8; lean_object* x_9; 
x_7 = lean_ctor_get(x_6, 1);
lean_inc(x_7);
lean_dec(x_6);
x_8 = l_main___closed__3;
x_9 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_7);
if (lean_obj_tag(x_9) == 0)
{
lean_object* x_10; lean_object* x_11; lean_object* x_12; 
x_10 = lean_ctor_get(x_9, 1);
lean_inc(x_10);
lean_dec(x_9);
x_11 = l_main___closed__4;
x_12 = l_IO_println___at_Lean_instEval___spec__1(x_11, x_10);
if (lean_obj_tag(x_12) == 0)
{
lean_object* x_13; lean_object* x_14; 
x_13 = lean_ctor_get(x_12, 1);
lean_inc(x_13);
lean_dec(x_12);
x_14 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_13);
if (lean_obj_tag(x_14) == 0)
{
lean_object* x_15; lean_object* x_16; lean_object* x_17; 
x_15 = lean_ctor_get(x_14, 1);
lean_inc(x_15);
lean_dec(x_14);
x_16 = l_main___closed__5;
x_17 = l_IO_println___at_Lean_instEval___spec__1(x_16, x_15);
if (lean_obj_tag(x_17) == 0)
{
lean_object* x_18; lean_object* x_19; lean_object* x_20; 
x_18 = lean_ctor_get(x_17, 1);
lean_inc(x_18);
lean_dec(x_17);
x_19 = l_main___closed__6;
x_20 = l_IO_println___at_Lean_instEval___spec__1(x_19, x_18);
if (lean_obj_tag(x_20) == 0)
{
lean_object* x_21; lean_object* x_22; lean_object* x_23; 
x_21 = lean_ctor_get(x_20, 1);
lean_inc(x_21);
lean_dec(x_20);
x_22 = l_main___closed__7;
x_23 = l_IO_println___at_Lean_instEval___spec__1(x_22, x_21);
if (lean_obj_tag(x_23) == 0)
{
lean_object* x_24; lean_object* x_25; 
x_24 = lean_ctor_get(x_23, 1);
lean_inc(x_24);
lean_dec(x_23);
x_25 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_24);
if (lean_obj_tag(x_25) == 0)
{
lean_object* x_26; lean_object* x_27; lean_object* x_28; 
x_26 = lean_ctor_get(x_25, 1);
lean_inc(x_26);
lean_dec(x_25);
x_27 = l_main___closed__8;
x_28 = l_IO_println___at_Lean_instEval___spec__1(x_27, x_26);
if (lean_obj_tag(x_28) == 0)
{
lean_object* x_29; lean_object* x_30; lean_object* x_31; 
x_29 = lean_ctor_get(x_28, 1);
lean_inc(x_29);
lean_dec(x_28);
x_30 = l_main___closed__9;
x_31 = l_IO_println___at_Lean_instEval___spec__1(x_30, x_29);
if (lean_obj_tag(x_31) == 0)
{
lean_object* x_32; lean_object* x_33; lean_object* x_34; 
x_32 = lean_ctor_get(x_31, 1);
lean_inc(x_32);
lean_dec(x_31);
x_33 = l_main___closed__10;
x_34 = l_IO_println___at_Lean_instEval___spec__1(x_33, x_32);
if (lean_obj_tag(x_34) == 0)
{
lean_object* x_35; lean_object* x_36; lean_object* x_37; 
x_35 = lean_ctor_get(x_34, 1);
lean_inc(x_35);
lean_dec(x_34);
x_36 = l_main___closed__11;
x_37 = l_IO_println___at_Lean_instEval___spec__1(x_36, x_35);
if (lean_obj_tag(x_37) == 0)
{
lean_object* x_38; lean_object* x_39; lean_object* x_40; 
x_38 = lean_ctor_get(x_37, 1);
lean_inc(x_38);
lean_dec(x_37);
x_39 = l_main___closed__12;
x_40 = l_IO_println___at_Lean_instEval___spec__1(x_39, x_38);
if (lean_obj_tag(x_40) == 0)
{
lean_object* x_41; lean_object* x_42; 
x_41 = lean_ctor_get(x_40, 1);
lean_inc(x_41);
lean_dec(x_40);
x_42 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_41);
if (lean_obj_tag(x_42) == 0)
{
lean_object* x_43; lean_object* x_44; lean_object* x_45; 
x_43 = lean_ctor_get(x_42, 1);
lean_inc(x_43);
lean_dec(x_42);
x_44 = l_main___closed__13;
x_45 = l_IO_println___at_Lean_instEval___spec__1(x_44, x_43);
if (lean_obj_tag(x_45) == 0)
{
lean_object* x_46; lean_object* x_47; lean_object* x_48; 
x_46 = lean_ctor_get(x_45, 1);
lean_inc(x_46);
lean_dec(x_45);
x_47 = l_main___closed__14;
x_48 = l_IO_println___at_Lean_instEval___spec__1(x_47, x_46);
if (lean_obj_tag(x_48) == 0)
{
lean_object* x_49; lean_object* x_50; lean_object* x_51; 
x_49 = lean_ctor_get(x_48, 1);
lean_inc(x_49);
lean_dec(x_48);
x_50 = l_main___closed__15;
x_51 = l_IO_println___at_Lean_instEval___spec__1(x_50, x_49);
if (lean_obj_tag(x_51) == 0)
{
lean_object* x_52; lean_object* x_53; lean_object* x_54; 
x_52 = lean_ctor_get(x_51, 1);
lean_inc(x_52);
lean_dec(x_51);
x_53 = l_main___closed__16;
x_54 = l_IO_println___at_Lean_instEval___spec__1(x_53, x_52);
if (lean_obj_tag(x_54) == 0)
{
lean_object* x_55; lean_object* x_56; 
x_55 = lean_ctor_get(x_54, 1);
lean_inc(x_55);
lean_dec(x_54);
x_56 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_55);
if (lean_obj_tag(x_56) == 0)
{
lean_object* x_57; lean_object* x_58; lean_object* x_59; 
x_57 = lean_ctor_get(x_56, 1);
lean_inc(x_57);
lean_dec(x_56);
x_58 = l_main___closed__17;
x_59 = l_IO_println___at_Lean_instEval___spec__1(x_58, x_57);
if (lean_obj_tag(x_59) == 0)
{
lean_object* x_60; lean_object* x_61; lean_object* x_62; 
x_60 = lean_ctor_get(x_59, 1);
lean_inc(x_60);
lean_dec(x_59);
x_61 = l_main___closed__18;
x_62 = l_IO_println___at_Lean_instEval___spec__1(x_61, x_60);
if (lean_obj_tag(x_62) == 0)
{
lean_object* x_63; lean_object* x_64; lean_object* x_65; 
x_63 = lean_ctor_get(x_62, 1);
lean_inc(x_63);
lean_dec(x_62);
x_64 = l_main___closed__19;
x_65 = l_IO_println___at_Lean_instEval___spec__1(x_64, x_63);
if (lean_obj_tag(x_65) == 0)
{
lean_object* x_66; lean_object* x_67; 
x_66 = lean_ctor_get(x_65, 1);
lean_inc(x_66);
lean_dec(x_65);
x_67 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_66);
if (lean_obj_tag(x_67) == 0)
{
lean_object* x_68; lean_object* x_69; lean_object* x_70; 
x_68 = lean_ctor_get(x_67, 1);
lean_inc(x_68);
lean_dec(x_67);
x_69 = l_main___closed__20;
x_70 = l_IO_println___at_Lean_instEval___spec__1(x_69, x_68);
if (lean_obj_tag(x_70) == 0)
{
lean_object* x_71; lean_object* x_72; lean_object* x_73; 
x_71 = lean_ctor_get(x_70, 1);
lean_inc(x_71);
lean_dec(x_70);
x_72 = l_main___closed__21;
x_73 = l_IO_println___at_Lean_instEval___spec__1(x_72, x_71);
if (lean_obj_tag(x_73) == 0)
{
lean_object* x_74; lean_object* x_75; lean_object* x_76; 
x_74 = lean_ctor_get(x_73, 1);
lean_inc(x_74);
lean_dec(x_73);
x_75 = l_main___closed__22;
x_76 = l_IO_println___at_Lean_instEval___spec__1(x_75, x_74);
if (lean_obj_tag(x_76) == 0)
{
lean_object* x_77; lean_object* x_78; 
x_77 = lean_ctor_get(x_76, 1);
lean_inc(x_77);
lean_dec(x_76);
x_78 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_77);
if (lean_obj_tag(x_78) == 0)
{
lean_object* x_79; lean_object* x_80; lean_object* x_81; 
x_79 = lean_ctor_get(x_78, 1);
lean_inc(x_79);
lean_dec(x_78);
x_80 = l_main___closed__23;
x_81 = l_IO_println___at_Lean_instEval___spec__1(x_80, x_79);
if (lean_obj_tag(x_81) == 0)
{
lean_object* x_82; lean_object* x_83; lean_object* x_84; 
x_82 = lean_ctor_get(x_81, 1);
lean_inc(x_82);
lean_dec(x_81);
x_83 = l_main___closed__24;
x_84 = l_IO_println___at_Lean_instEval___spec__1(x_83, x_82);
if (lean_obj_tag(x_84) == 0)
{
lean_object* x_85; lean_object* x_86; 
x_85 = lean_ctor_get(x_84, 1);
lean_inc(x_85);
lean_dec(x_84);
x_86 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_85);
if (lean_obj_tag(x_86) == 0)
{
lean_object* x_87; lean_object* x_88; lean_object* x_89; 
x_87 = lean_ctor_get(x_86, 1);
lean_inc(x_87);
lean_dec(x_86);
x_88 = l_main___closed__25;
x_89 = l_IO_println___at_Lean_instEval___spec__1(x_88, x_87);
if (lean_obj_tag(x_89) == 0)
{
lean_object* x_90; lean_object* x_91; lean_object* x_92; 
x_90 = lean_ctor_get(x_89, 1);
lean_inc(x_90);
lean_dec(x_89);
x_91 = l_main___closed__26;
x_92 = l_IO_println___at_Lean_instEval___spec__1(x_91, x_90);
if (lean_obj_tag(x_92) == 0)
{
lean_object* x_93; lean_object* x_94; lean_object* x_95; 
x_93 = lean_ctor_get(x_92, 1);
lean_inc(x_93);
lean_dec(x_92);
x_94 = l_main___closed__27;
x_95 = l_IO_println___at_Lean_instEval___spec__1(x_94, x_93);
if (lean_obj_tag(x_95) == 0)
{
lean_object* x_96; lean_object* x_97; 
x_96 = lean_ctor_get(x_95, 1);
lean_inc(x_96);
lean_dec(x_95);
x_97 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_96);
if (lean_obj_tag(x_97) == 0)
{
lean_object* x_98; lean_object* x_99; lean_object* x_100; 
x_98 = lean_ctor_get(x_97, 1);
lean_inc(x_98);
lean_dec(x_97);
x_99 = l_main___closed__28;
x_100 = l_IO_println___at_Lean_instEval___spec__1(x_99, x_98);
if (lean_obj_tag(x_100) == 0)
{
lean_object* x_101; lean_object* x_102; lean_object* x_103; 
x_101 = lean_ctor_get(x_100, 1);
lean_inc(x_101);
lean_dec(x_100);
x_102 = l_main___closed__29;
x_103 = l_IO_println___at_Lean_instEval___spec__1(x_102, x_101);
if (lean_obj_tag(x_103) == 0)
{
lean_object* x_104; lean_object* x_105; lean_object* x_106; 
x_104 = lean_ctor_get(x_103, 1);
lean_inc(x_104);
lean_dec(x_103);
x_105 = l_main___closed__30;
x_106 = l_IO_println___at_Lean_instEval___spec__1(x_105, x_104);
if (lean_obj_tag(x_106) == 0)
{
lean_object* x_107; lean_object* x_108; 
x_107 = lean_ctor_get(x_106, 1);
lean_inc(x_107);
lean_dec(x_106);
x_108 = l_IO_println___at_Lean_instEval___spec__1(x_8, x_107);
if (lean_obj_tag(x_108) == 0)
{
lean_object* x_109; lean_object* x_110; lean_object* x_111; 
x_109 = lean_ctor_get(x_108, 1);
lean_inc(x_109);
lean_dec(x_108);
x_110 = l_main___closed__31;
x_111 = l_IO_println___at_Lean_instEval___spec__1(x_110, x_109);
return x_111;
}
else
{
uint8_t x_112; 
x_112 = !lean_is_exclusive(x_108);
if (x_112 == 0)
{
return x_108;
}
else
{
lean_object* x_113; lean_object* x_114; lean_object* x_115; 
x_113 = lean_ctor_get(x_108, 0);
x_114 = lean_ctor_get(x_108, 1);
lean_inc(x_114);
lean_inc(x_113);
lean_dec(x_108);
x_115 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_115, 0, x_113);
lean_ctor_set(x_115, 1, x_114);
return x_115;
}
}
}
else
{
uint8_t x_116; 
x_116 = !lean_is_exclusive(x_106);
if (x_116 == 0)
{
return x_106;
}
else
{
lean_object* x_117; lean_object* x_118; lean_object* x_119; 
x_117 = lean_ctor_get(x_106, 0);
x_118 = lean_ctor_get(x_106, 1);
lean_inc(x_118);
lean_inc(x_117);
lean_dec(x_106);
x_119 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_119, 0, x_117);
lean_ctor_set(x_119, 1, x_118);
return x_119;
}
}
}
else
{
uint8_t x_120; 
x_120 = !lean_is_exclusive(x_103);
if (x_120 == 0)
{
return x_103;
}
else
{
lean_object* x_121; lean_object* x_122; lean_object* x_123; 
x_121 = lean_ctor_get(x_103, 0);
x_122 = lean_ctor_get(x_103, 1);
lean_inc(x_122);
lean_inc(x_121);
lean_dec(x_103);
x_123 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_123, 0, x_121);
lean_ctor_set(x_123, 1, x_122);
return x_123;
}
}
}
else
{
uint8_t x_124; 
x_124 = !lean_is_exclusive(x_100);
if (x_124 == 0)
{
return x_100;
}
else
{
lean_object* x_125; lean_object* x_126; lean_object* x_127; 
x_125 = lean_ctor_get(x_100, 0);
x_126 = lean_ctor_get(x_100, 1);
lean_inc(x_126);
lean_inc(x_125);
lean_dec(x_100);
x_127 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_127, 0, x_125);
lean_ctor_set(x_127, 1, x_126);
return x_127;
}
}
}
else
{
uint8_t x_128; 
x_128 = !lean_is_exclusive(x_97);
if (x_128 == 0)
{
return x_97;
}
else
{
lean_object* x_129; lean_object* x_130; lean_object* x_131; 
x_129 = lean_ctor_get(x_97, 0);
x_130 = lean_ctor_get(x_97, 1);
lean_inc(x_130);
lean_inc(x_129);
lean_dec(x_97);
x_131 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_131, 0, x_129);
lean_ctor_set(x_131, 1, x_130);
return x_131;
}
}
}
else
{
uint8_t x_132; 
x_132 = !lean_is_exclusive(x_95);
if (x_132 == 0)
{
return x_95;
}
else
{
lean_object* x_133; lean_object* x_134; lean_object* x_135; 
x_133 = lean_ctor_get(x_95, 0);
x_134 = lean_ctor_get(x_95, 1);
lean_inc(x_134);
lean_inc(x_133);
lean_dec(x_95);
x_135 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_135, 0, x_133);
lean_ctor_set(x_135, 1, x_134);
return x_135;
}
}
}
else
{
uint8_t x_136; 
x_136 = !lean_is_exclusive(x_92);
if (x_136 == 0)
{
return x_92;
}
else
{
lean_object* x_137; lean_object* x_138; lean_object* x_139; 
x_137 = lean_ctor_get(x_92, 0);
x_138 = lean_ctor_get(x_92, 1);
lean_inc(x_138);
lean_inc(x_137);
lean_dec(x_92);
x_139 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_139, 0, x_137);
lean_ctor_set(x_139, 1, x_138);
return x_139;
}
}
}
else
{
uint8_t x_140; 
x_140 = !lean_is_exclusive(x_89);
if (x_140 == 0)
{
return x_89;
}
else
{
lean_object* x_141; lean_object* x_142; lean_object* x_143; 
x_141 = lean_ctor_get(x_89, 0);
x_142 = lean_ctor_get(x_89, 1);
lean_inc(x_142);
lean_inc(x_141);
lean_dec(x_89);
x_143 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_143, 0, x_141);
lean_ctor_set(x_143, 1, x_142);
return x_143;
}
}
}
else
{
uint8_t x_144; 
x_144 = !lean_is_exclusive(x_86);
if (x_144 == 0)
{
return x_86;
}
else
{
lean_object* x_145; lean_object* x_146; lean_object* x_147; 
x_145 = lean_ctor_get(x_86, 0);
x_146 = lean_ctor_get(x_86, 1);
lean_inc(x_146);
lean_inc(x_145);
lean_dec(x_86);
x_147 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_147, 0, x_145);
lean_ctor_set(x_147, 1, x_146);
return x_147;
}
}
}
else
{
uint8_t x_148; 
x_148 = !lean_is_exclusive(x_84);
if (x_148 == 0)
{
return x_84;
}
else
{
lean_object* x_149; lean_object* x_150; lean_object* x_151; 
x_149 = lean_ctor_get(x_84, 0);
x_150 = lean_ctor_get(x_84, 1);
lean_inc(x_150);
lean_inc(x_149);
lean_dec(x_84);
x_151 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_151, 0, x_149);
lean_ctor_set(x_151, 1, x_150);
return x_151;
}
}
}
else
{
uint8_t x_152; 
x_152 = !lean_is_exclusive(x_81);
if (x_152 == 0)
{
return x_81;
}
else
{
lean_object* x_153; lean_object* x_154; lean_object* x_155; 
x_153 = lean_ctor_get(x_81, 0);
x_154 = lean_ctor_get(x_81, 1);
lean_inc(x_154);
lean_inc(x_153);
lean_dec(x_81);
x_155 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_155, 0, x_153);
lean_ctor_set(x_155, 1, x_154);
return x_155;
}
}
}
else
{
uint8_t x_156; 
x_156 = !lean_is_exclusive(x_78);
if (x_156 == 0)
{
return x_78;
}
else
{
lean_object* x_157; lean_object* x_158; lean_object* x_159; 
x_157 = lean_ctor_get(x_78, 0);
x_158 = lean_ctor_get(x_78, 1);
lean_inc(x_158);
lean_inc(x_157);
lean_dec(x_78);
x_159 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_159, 0, x_157);
lean_ctor_set(x_159, 1, x_158);
return x_159;
}
}
}
else
{
uint8_t x_160; 
x_160 = !lean_is_exclusive(x_76);
if (x_160 == 0)
{
return x_76;
}
else
{
lean_object* x_161; lean_object* x_162; lean_object* x_163; 
x_161 = lean_ctor_get(x_76, 0);
x_162 = lean_ctor_get(x_76, 1);
lean_inc(x_162);
lean_inc(x_161);
lean_dec(x_76);
x_163 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_163, 0, x_161);
lean_ctor_set(x_163, 1, x_162);
return x_163;
}
}
}
else
{
uint8_t x_164; 
x_164 = !lean_is_exclusive(x_73);
if (x_164 == 0)
{
return x_73;
}
else
{
lean_object* x_165; lean_object* x_166; lean_object* x_167; 
x_165 = lean_ctor_get(x_73, 0);
x_166 = lean_ctor_get(x_73, 1);
lean_inc(x_166);
lean_inc(x_165);
lean_dec(x_73);
x_167 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_167, 0, x_165);
lean_ctor_set(x_167, 1, x_166);
return x_167;
}
}
}
else
{
uint8_t x_168; 
x_168 = !lean_is_exclusive(x_70);
if (x_168 == 0)
{
return x_70;
}
else
{
lean_object* x_169; lean_object* x_170; lean_object* x_171; 
x_169 = lean_ctor_get(x_70, 0);
x_170 = lean_ctor_get(x_70, 1);
lean_inc(x_170);
lean_inc(x_169);
lean_dec(x_70);
x_171 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_171, 0, x_169);
lean_ctor_set(x_171, 1, x_170);
return x_171;
}
}
}
else
{
uint8_t x_172; 
x_172 = !lean_is_exclusive(x_67);
if (x_172 == 0)
{
return x_67;
}
else
{
lean_object* x_173; lean_object* x_174; lean_object* x_175; 
x_173 = lean_ctor_get(x_67, 0);
x_174 = lean_ctor_get(x_67, 1);
lean_inc(x_174);
lean_inc(x_173);
lean_dec(x_67);
x_175 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_175, 0, x_173);
lean_ctor_set(x_175, 1, x_174);
return x_175;
}
}
}
else
{
uint8_t x_176; 
x_176 = !lean_is_exclusive(x_65);
if (x_176 == 0)
{
return x_65;
}
else
{
lean_object* x_177; lean_object* x_178; lean_object* x_179; 
x_177 = lean_ctor_get(x_65, 0);
x_178 = lean_ctor_get(x_65, 1);
lean_inc(x_178);
lean_inc(x_177);
lean_dec(x_65);
x_179 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_179, 0, x_177);
lean_ctor_set(x_179, 1, x_178);
return x_179;
}
}
}
else
{
uint8_t x_180; 
x_180 = !lean_is_exclusive(x_62);
if (x_180 == 0)
{
return x_62;
}
else
{
lean_object* x_181; lean_object* x_182; lean_object* x_183; 
x_181 = lean_ctor_get(x_62, 0);
x_182 = lean_ctor_get(x_62, 1);
lean_inc(x_182);
lean_inc(x_181);
lean_dec(x_62);
x_183 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_183, 0, x_181);
lean_ctor_set(x_183, 1, x_182);
return x_183;
}
}
}
else
{
uint8_t x_184; 
x_184 = !lean_is_exclusive(x_59);
if (x_184 == 0)
{
return x_59;
}
else
{
lean_object* x_185; lean_object* x_186; lean_object* x_187; 
x_185 = lean_ctor_get(x_59, 0);
x_186 = lean_ctor_get(x_59, 1);
lean_inc(x_186);
lean_inc(x_185);
lean_dec(x_59);
x_187 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_187, 0, x_185);
lean_ctor_set(x_187, 1, x_186);
return x_187;
}
}
}
else
{
uint8_t x_188; 
x_188 = !lean_is_exclusive(x_56);
if (x_188 == 0)
{
return x_56;
}
else
{
lean_object* x_189; lean_object* x_190; lean_object* x_191; 
x_189 = lean_ctor_get(x_56, 0);
x_190 = lean_ctor_get(x_56, 1);
lean_inc(x_190);
lean_inc(x_189);
lean_dec(x_56);
x_191 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_191, 0, x_189);
lean_ctor_set(x_191, 1, x_190);
return x_191;
}
}
}
else
{
uint8_t x_192; 
x_192 = !lean_is_exclusive(x_54);
if (x_192 == 0)
{
return x_54;
}
else
{
lean_object* x_193; lean_object* x_194; lean_object* x_195; 
x_193 = lean_ctor_get(x_54, 0);
x_194 = lean_ctor_get(x_54, 1);
lean_inc(x_194);
lean_inc(x_193);
lean_dec(x_54);
x_195 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_195, 0, x_193);
lean_ctor_set(x_195, 1, x_194);
return x_195;
}
}
}
else
{
uint8_t x_196; 
x_196 = !lean_is_exclusive(x_51);
if (x_196 == 0)
{
return x_51;
}
else
{
lean_object* x_197; lean_object* x_198; lean_object* x_199; 
x_197 = lean_ctor_get(x_51, 0);
x_198 = lean_ctor_get(x_51, 1);
lean_inc(x_198);
lean_inc(x_197);
lean_dec(x_51);
x_199 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_199, 0, x_197);
lean_ctor_set(x_199, 1, x_198);
return x_199;
}
}
}
else
{
uint8_t x_200; 
x_200 = !lean_is_exclusive(x_48);
if (x_200 == 0)
{
return x_48;
}
else
{
lean_object* x_201; lean_object* x_202; lean_object* x_203; 
x_201 = lean_ctor_get(x_48, 0);
x_202 = lean_ctor_get(x_48, 1);
lean_inc(x_202);
lean_inc(x_201);
lean_dec(x_48);
x_203 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_203, 0, x_201);
lean_ctor_set(x_203, 1, x_202);
return x_203;
}
}
}
else
{
uint8_t x_204; 
x_204 = !lean_is_exclusive(x_45);
if (x_204 == 0)
{
return x_45;
}
else
{
lean_object* x_205; lean_object* x_206; lean_object* x_207; 
x_205 = lean_ctor_get(x_45, 0);
x_206 = lean_ctor_get(x_45, 1);
lean_inc(x_206);
lean_inc(x_205);
lean_dec(x_45);
x_207 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_207, 0, x_205);
lean_ctor_set(x_207, 1, x_206);
return x_207;
}
}
}
else
{
uint8_t x_208; 
x_208 = !lean_is_exclusive(x_42);
if (x_208 == 0)
{
return x_42;
}
else
{
lean_object* x_209; lean_object* x_210; lean_object* x_211; 
x_209 = lean_ctor_get(x_42, 0);
x_210 = lean_ctor_get(x_42, 1);
lean_inc(x_210);
lean_inc(x_209);
lean_dec(x_42);
x_211 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_211, 0, x_209);
lean_ctor_set(x_211, 1, x_210);
return x_211;
}
}
}
else
{
uint8_t x_212; 
x_212 = !lean_is_exclusive(x_40);
if (x_212 == 0)
{
return x_40;
}
else
{
lean_object* x_213; lean_object* x_214; lean_object* x_215; 
x_213 = lean_ctor_get(x_40, 0);
x_214 = lean_ctor_get(x_40, 1);
lean_inc(x_214);
lean_inc(x_213);
lean_dec(x_40);
x_215 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_215, 0, x_213);
lean_ctor_set(x_215, 1, x_214);
return x_215;
}
}
}
else
{
uint8_t x_216; 
x_216 = !lean_is_exclusive(x_37);
if (x_216 == 0)
{
return x_37;
}
else
{
lean_object* x_217; lean_object* x_218; lean_object* x_219; 
x_217 = lean_ctor_get(x_37, 0);
x_218 = lean_ctor_get(x_37, 1);
lean_inc(x_218);
lean_inc(x_217);
lean_dec(x_37);
x_219 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_219, 0, x_217);
lean_ctor_set(x_219, 1, x_218);
return x_219;
}
}
}
else
{
uint8_t x_220; 
x_220 = !lean_is_exclusive(x_34);
if (x_220 == 0)
{
return x_34;
}
else
{
lean_object* x_221; lean_object* x_222; lean_object* x_223; 
x_221 = lean_ctor_get(x_34, 0);
x_222 = lean_ctor_get(x_34, 1);
lean_inc(x_222);
lean_inc(x_221);
lean_dec(x_34);
x_223 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_223, 0, x_221);
lean_ctor_set(x_223, 1, x_222);
return x_223;
}
}
}
else
{
uint8_t x_224; 
x_224 = !lean_is_exclusive(x_31);
if (x_224 == 0)
{
return x_31;
}
else
{
lean_object* x_225; lean_object* x_226; lean_object* x_227; 
x_225 = lean_ctor_get(x_31, 0);
x_226 = lean_ctor_get(x_31, 1);
lean_inc(x_226);
lean_inc(x_225);
lean_dec(x_31);
x_227 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_227, 0, x_225);
lean_ctor_set(x_227, 1, x_226);
return x_227;
}
}
}
else
{
uint8_t x_228; 
x_228 = !lean_is_exclusive(x_28);
if (x_228 == 0)
{
return x_28;
}
else
{
lean_object* x_229; lean_object* x_230; lean_object* x_231; 
x_229 = lean_ctor_get(x_28, 0);
x_230 = lean_ctor_get(x_28, 1);
lean_inc(x_230);
lean_inc(x_229);
lean_dec(x_28);
x_231 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_231, 0, x_229);
lean_ctor_set(x_231, 1, x_230);
return x_231;
}
}
}
else
{
uint8_t x_232; 
x_232 = !lean_is_exclusive(x_25);
if (x_232 == 0)
{
return x_25;
}
else
{
lean_object* x_233; lean_object* x_234; lean_object* x_235; 
x_233 = lean_ctor_get(x_25, 0);
x_234 = lean_ctor_get(x_25, 1);
lean_inc(x_234);
lean_inc(x_233);
lean_dec(x_25);
x_235 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_235, 0, x_233);
lean_ctor_set(x_235, 1, x_234);
return x_235;
}
}
}
else
{
uint8_t x_236; 
x_236 = !lean_is_exclusive(x_23);
if (x_236 == 0)
{
return x_23;
}
else
{
lean_object* x_237; lean_object* x_238; lean_object* x_239; 
x_237 = lean_ctor_get(x_23, 0);
x_238 = lean_ctor_get(x_23, 1);
lean_inc(x_238);
lean_inc(x_237);
lean_dec(x_23);
x_239 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_239, 0, x_237);
lean_ctor_set(x_239, 1, x_238);
return x_239;
}
}
}
else
{
uint8_t x_240; 
x_240 = !lean_is_exclusive(x_20);
if (x_240 == 0)
{
return x_20;
}
else
{
lean_object* x_241; lean_object* x_242; lean_object* x_243; 
x_241 = lean_ctor_get(x_20, 0);
x_242 = lean_ctor_get(x_20, 1);
lean_inc(x_242);
lean_inc(x_241);
lean_dec(x_20);
x_243 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_243, 0, x_241);
lean_ctor_set(x_243, 1, x_242);
return x_243;
}
}
}
else
{
uint8_t x_244; 
x_244 = !lean_is_exclusive(x_17);
if (x_244 == 0)
{
return x_17;
}
else
{
lean_object* x_245; lean_object* x_246; lean_object* x_247; 
x_245 = lean_ctor_get(x_17, 0);
x_246 = lean_ctor_get(x_17, 1);
lean_inc(x_246);
lean_inc(x_245);
lean_dec(x_17);
x_247 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_247, 0, x_245);
lean_ctor_set(x_247, 1, x_246);
return x_247;
}
}
}
else
{
uint8_t x_248; 
x_248 = !lean_is_exclusive(x_14);
if (x_248 == 0)
{
return x_14;
}
else
{
lean_object* x_249; lean_object* x_250; lean_object* x_251; 
x_249 = lean_ctor_get(x_14, 0);
x_250 = lean_ctor_get(x_14, 1);
lean_inc(x_250);
lean_inc(x_249);
lean_dec(x_14);
x_251 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_251, 0, x_249);
lean_ctor_set(x_251, 1, x_250);
return x_251;
}
}
}
else
{
uint8_t x_252; 
x_252 = !lean_is_exclusive(x_12);
if (x_252 == 0)
{
return x_12;
}
else
{
lean_object* x_253; lean_object* x_254; lean_object* x_255; 
x_253 = lean_ctor_get(x_12, 0);
x_254 = lean_ctor_get(x_12, 1);
lean_inc(x_254);
lean_inc(x_253);
lean_dec(x_12);
x_255 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_255, 0, x_253);
lean_ctor_set(x_255, 1, x_254);
return x_255;
}
}
}
else
{
uint8_t x_256; 
x_256 = !lean_is_exclusive(x_9);
if (x_256 == 0)
{
return x_9;
}
else
{
lean_object* x_257; lean_object* x_258; lean_object* x_259; 
x_257 = lean_ctor_get(x_9, 0);
x_258 = lean_ctor_get(x_9, 1);
lean_inc(x_258);
lean_inc(x_257);
lean_dec(x_9);
x_259 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_259, 0, x_257);
lean_ctor_set(x_259, 1, x_258);
return x_259;
}
}
}
else
{
uint8_t x_260; 
x_260 = !lean_is_exclusive(x_6);
if (x_260 == 0)
{
return x_6;
}
else
{
lean_object* x_261; lean_object* x_262; lean_object* x_263; 
x_261 = lean_ctor_get(x_6, 0);
x_262 = lean_ctor_get(x_6, 1);
lean_inc(x_262);
lean_inc(x_261);
lean_dec(x_6);
x_263 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_263, 0, x_261);
lean_ctor_set(x_263, 1, x_262);
return x_263;
}
}
}
else
{
uint8_t x_264; 
x_264 = !lean_is_exclusive(x_3);
if (x_264 == 0)
{
return x_3;
}
else
{
lean_object* x_265; lean_object* x_266; lean_object* x_267; 
x_265 = lean_ctor_get(x_3, 0);
x_266 = lean_ctor_get(x_3, 1);
lean_inc(x_266);
lean_inc(x_265);
lean_dec(x_3);
x_267 = lean_alloc_ctor(1, 2, 0);
lean_ctor_set(x_267, 0, x_265);
lean_ctor_set(x_267, 1, x_266);
return x_267;
}
}
}
}
lean_object* initialize_Init(uint8_t builtin, lean_object*);
lean_object* initialize_Intercloud_Basic(uint8_t builtin, lean_object*);
static bool _G_initialized = false;
LEAN_EXPORT lean_object* initialize_Main(uint8_t builtin, lean_object* w) {
lean_object * res;
if (_G_initialized) return lean_io_result_mk_ok(lean_box(0));
_G_initialized = true;
res = initialize_Init(builtin, lean_io_mk_world());
if (lean_io_result_is_error(res)) return res;
lean_dec_ref(res);
res = initialize_Intercloud_Basic(builtin, lean_io_mk_world());
if (lean_io_result_is_error(res)) return res;
lean_dec_ref(res);
l_main___closed__1 = _init_l_main___closed__1();
lean_mark_persistent(l_main___closed__1);
l_main___closed__2 = _init_l_main___closed__2();
lean_mark_persistent(l_main___closed__2);
l_main___closed__3 = _init_l_main___closed__3();
lean_mark_persistent(l_main___closed__3);
l_main___closed__4 = _init_l_main___closed__4();
lean_mark_persistent(l_main___closed__4);
l_main___closed__5 = _init_l_main___closed__5();
lean_mark_persistent(l_main___closed__5);
l_main___closed__6 = _init_l_main___closed__6();
lean_mark_persistent(l_main___closed__6);
l_main___closed__7 = _init_l_main___closed__7();
lean_mark_persistent(l_main___closed__7);
l_main___closed__8 = _init_l_main___closed__8();
lean_mark_persistent(l_main___closed__8);
l_main___closed__9 = _init_l_main___closed__9();
lean_mark_persistent(l_main___closed__9);
l_main___closed__10 = _init_l_main___closed__10();
lean_mark_persistent(l_main___closed__10);
l_main___closed__11 = _init_l_main___closed__11();
lean_mark_persistent(l_main___closed__11);
l_main___closed__12 = _init_l_main___closed__12();
lean_mark_persistent(l_main___closed__12);
l_main___closed__13 = _init_l_main___closed__13();
lean_mark_persistent(l_main___closed__13);
l_main___closed__14 = _init_l_main___closed__14();
lean_mark_persistent(l_main___closed__14);
l_main___closed__15 = _init_l_main___closed__15();
lean_mark_persistent(l_main___closed__15);
l_main___closed__16 = _init_l_main___closed__16();
lean_mark_persistent(l_main___closed__16);
l_main___closed__17 = _init_l_main___closed__17();
lean_mark_persistent(l_main___closed__17);
l_main___closed__18 = _init_l_main___closed__18();
lean_mark_persistent(l_main___closed__18);
l_main___closed__19 = _init_l_main___closed__19();
lean_mark_persistent(l_main___closed__19);
l_main___closed__20 = _init_l_main___closed__20();
lean_mark_persistent(l_main___closed__20);
l_main___closed__21 = _init_l_main___closed__21();
lean_mark_persistent(l_main___closed__21);
l_main___closed__22 = _init_l_main___closed__22();
lean_mark_persistent(l_main___closed__22);
l_main___closed__23 = _init_l_main___closed__23();
lean_mark_persistent(l_main___closed__23);
l_main___closed__24 = _init_l_main___closed__24();
lean_mark_persistent(l_main___closed__24);
l_main___closed__25 = _init_l_main___closed__25();
lean_mark_persistent(l_main___closed__25);
l_main___closed__26 = _init_l_main___closed__26();
lean_mark_persistent(l_main___closed__26);
l_main___closed__27 = _init_l_main___closed__27();
lean_mark_persistent(l_main___closed__27);
l_main___closed__28 = _init_l_main___closed__28();
lean_mark_persistent(l_main___closed__28);
l_main___closed__29 = _init_l_main___closed__29();
lean_mark_persistent(l_main___closed__29);
l_main___closed__30 = _init_l_main___closed__30();
lean_mark_persistent(l_main___closed__30);
l_main___closed__31 = _init_l_main___closed__31();
lean_mark_persistent(l_main___closed__31);
return lean_io_result_mk_ok(lean_box(0));
}
void lean_initialize_runtime_module();

  #if defined(WIN32) || defined(_WIN32)
  #include <windows.h>
  #endif

  int main(int argc, char ** argv) {
  #if defined(WIN32) || defined(_WIN32)
  SetErrorMode(SEM_FAILCRITICALERRORS);
  #endif
  lean_object* in; lean_object* res;
lean_initialize_runtime_module();
lean_set_panic_messages(false);
res = initialize_Main(1 /* builtin */, lean_io_mk_world());
lean_set_panic_messages(true);
lean_io_mark_end_initialization();
if (lean_io_result_is_ok(res)) {
lean_dec_ref(res);
lean_init_task_manager();
res = _lean_main(lean_io_mk_world());
}
lean_finalize_task_manager();
if (lean_io_result_is_ok(res)) {
  int ret = 0;
  lean_dec_ref(res);
  return ret;
} else {
  lean_io_result_show_error(res);
  lean_dec_ref(res);
  return 1;
}
}
#ifdef __cplusplus
}
#endif
