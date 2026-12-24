import Mathlib.Analysis.Normed.Module.Convex
import Mathlib.Topology.Order.IntermediateValue
import Mathlib.Analysis.Normed.Order.Lattice
import Mathlib.Tactic

/-!
# Every hole the generator keeps can be won

`Roll`    one shot over flat ground, tick by tick, exactly as `stepBall` slows a ball.
`Capsule` a ball that starts and stops near a leg's two ends never leaves the leg's capsule.
`Timing`  a gap in a periodic obstacle always comes round again, and sampling it is enough.
`Line`    a chain of checked legs wins from its tee, from every checkpoint, in at most one stroke a leg.
`Search`  a search that only keeps checked holes ends on a checked hole, however wild the candidates.
-/

open Set Metric

namespace Golf

/-! ## Roll -/
section Roll
variable (a b dt : ℝ)

noncomputable def slow (v : ℝ) : ℝ := max 0 (v - (a + b * v) * dt)

noncomputable def speed : ℕ → ℝ → ℝ
  | 0, v => v
  | n + 1, v => slow a b dt (speed n v)

noncomputable def dist : ℕ → ℝ → ℝ
  | 0, _ => 0
  | n + 1, v => dist n v + speed a b dt (n + 1) v * dt

lemma slow_nonneg (v : ℝ) : 0 ≤ slow a b dt v := le_max_left _ _

lemma continuous_slow : Continuous (slow a b dt) := by
  unfold slow; fun_prop

lemma continuous_speed (n : ℕ) : Continuous (speed a b dt n) := by
  induction n with
  | zero => exact continuous_id
  | succ n ih => exact (continuous_slow a b dt).comp ih

lemma continuous_dist (n : ℕ) : Continuous (dist a b dt n) := by
  induction n with
  | zero => exact continuous_const
  | succ n ih => exact ih.add ((continuous_speed a b dt (n + 1)).mul continuous_const)

lemma speed_nonneg {v : ℝ} (hv : 0 ≤ v) : ∀ n, 0 ≤ speed a b dt n v
  | 0 => hv
  | _ + 1 => slow_nonneg a b dt _

variable {a b dt}

lemma speed_zero (ha : 0 ≤ a) (hdt : 0 ≤ dt) : ∀ n, speed a b dt n 0 = 0
  | 0 => rfl
  | n + 1 => by
      have h := speed_zero ha hdt n
      simp only [speed, h, slow]
      exact max_eq_left (by nlinarith [mul_nonneg ha hdt])

lemma dist_zero (ha : 0 ≤ a) (hdt : 0 ≤ dt) : ∀ n, dist a b dt n 0 = 0
  | 0 => rfl
  | n + 1 => by simp [dist, dist_zero ha hdt n, speed_zero ha hdt (n + 1)]

lemma dist_step {v : ℝ} (hv : 0 ≤ v) (hdt : 0 ≤ dt) (n : ℕ) :
    dist a b dt n v ≤ dist a b dt (n + 1) v := by
  have := mul_nonneg (speed_nonneg a b dt hv (n + 1)) hdt
  simp only [dist]; linarith

lemma dist_mono {v : ℝ} (hv : 0 ≤ v) (hdt : 0 ≤ dt) : Monotone fun n => dist a b dt n v :=
  monotone_nat_of_le_succ fun n => dist_step hv hdt n

lemma dist_nonneg' {v : ℝ} (hv : 0 ≤ v) (hdt : 0 ≤ dt) (n : ℕ) : 0 ≤ dist a b dt n v :=
  dist_mono hv hdt (Nat.zero_le n)

/-- Every ball stops: it loses at least `a * dt` of speed a tick. -/
theorem stops (ha : 0 < a) (hb : 0 ≤ b) (hdt : 0 < dt) {v : ℝ} (hv : 0 ≤ v) :
    ∃ N, ∀ n ≥ N, speed a b dt n v = 0 := by
  have loses : ∀ n, speed a b dt n v ≤ max 0 (v - n * (a * dt)) := by
    intro n
    induction n with
    | zero => simp [speed]
    | succ n ih =>
      have h0 := speed_nonneg a b dt hv n
      simp only [speed, slow]
      refine max_le (le_max_left _ _) ?_
      rcases le_total (v - n * (a * dt)) 0 with h | h
      · rw [max_eq_left h] at ih
        have : speed a b dt n v = 0 := le_antisymm ih h0
        rw [this]
        exact le_trans (by nlinarith [mul_pos ha hdt]) (le_max_left _ _)
      · rw [max_eq_right h] at ih
        refine le_trans ?_ (le_max_right _ _)
        push_cast
        nlinarith [mul_nonneg (mul_nonneg hb h0) hdt.le]
  obtain ⟨N, hN⟩ := exists_nat_gt (v / (a * dt))
  refine ⟨N, fun n hn => le_antisymm ?_ (speed_nonneg a b dt hv n)⟩
  refine (loses n).trans (max_le le_rfl ?_)
  have hpos := mul_pos ha hdt
  have h1 : v < N * (a * dt) := (div_lt_iff₀ hpos).1 hN
  have h2 : (N : ℝ) ≤ n := by exact_mod_cast hn
  nlinarith

/-- For any distance a full-power shot can cover there is a power that covers exactly it. -/
theorem exists_power (ha : 0 ≤ a) (hdt : 0 ≤ dt) {top L : ℝ} (ht : 0 ≤ top) (n : ℕ)
    (hL : 0 ≤ L) (hreach : L ≤ dist a b dt n top) :
    ∃ v ∈ Icc 0 top, dist a b dt n v = L := by
  have h := intermediate_value_Icc ht (continuous_dist a b dt n).continuousOn
  rw [dist_zero ha hdt n] at h
  exact h ⟨hL, hreach⟩

end Roll

/-! ## Capsule -/
section Capsule
variable {E : Type*} [NormedAddCommGroup E] [NormedSpace ℝ E]

/-- Where a ball hit from `p` towards `q` is once it has rolled `d` of the `L` between them. -/
noncomputable def along (p q : E) (L d : ℝ) : E := p + (d / L) • (q - p)

def capsule (w w' : E) (ρ : ℝ) : Set E := {x | ∃ y ∈ segment ℝ w w', ‖x - y‖ ≤ ρ}

theorem segment_in_capsule {w w' p q : E} {ρ : ℝ} (hp : ‖p - w‖ ≤ ρ) (hq : ‖q - w'‖ ≤ ρ) :
    segment ℝ p q ⊆ capsule w w' ρ := by
  rintro x ⟨s, t, hs, ht, hst, rfl⟩
  refine ⟨s • w + t • w', ⟨s, t, hs, ht, hst, rfl⟩, ?_⟩
  have e : s • p + t • q - (s • w + t • w') = s • (p - w) + t • (q - w') := by
    simp only [smul_sub]; abel
  rw [e]
  calc ‖s • (p - w) + t • (q - w')‖ ≤ ‖s • (p - w)‖ + ‖t • (q - w')‖ := norm_add_le _ _
    _ = s * ‖p - w‖ + t * ‖q - w'‖ := by
        rw [norm_smul, norm_smul, Real.norm_of_nonneg hs, Real.norm_of_nonneg ht]
    _ ≤ s * ρ + t * ρ := by gcongr
    _ = ρ := by rw [← add_mul, hst, one_mul]

theorem along_mem_segment {p q : E} {L d : ℝ} (hL : 0 < L) (h0 : 0 ≤ d) (hd : d ≤ L) :
    along p q L d ∈ segment ℝ p q := by
  have h1 : d / L ≤ 1 := (div_le_one hL).2 hd
  refine ⟨1 - d / L, d / L, by linarith, div_nonneg h0 hL.le, by ring, ?_⟩
  simp only [along, smul_sub, sub_smul, one_smul]; abel

/-- The roll theorem: from anywhere within `ρ` of a leg's start there is a shot that stops on the
    leg's end and never once leaves the leg's capsule on the way. -/
theorem leg_shot {a b dt top ρ : ℝ} (ha : 0 ≤ a) (hdt : 0 ≤ dt) (ht : 0 ≤ top) (hρ : 0 ≤ ρ)
    {w w' p : E} (n : ℕ) (hp : ‖p - w‖ ≤ ρ) (hne : p ≠ w')
    (hreach : ‖w' - p‖ ≤ dist a b dt n top) :
    ∃ v ∈ Icc 0 top, along p w' ‖w' - p‖ (dist a b dt n v) = w' ∧
      ∀ k ≤ n, along p w' ‖w' - p‖ (dist a b dt k v) ∈ capsule w w' ρ := by
  have hL : 0 < ‖w' - p‖ := norm_pos_iff.2 (sub_ne_zero.2 hne.symm)
  obtain ⟨v, hv, hd⟩ := exists_power (b := b) ha hdt ht n hL.le hreach
  refine ⟨v, hv, ?_, fun k hk => ?_⟩
  · rw [hd, along, div_self hL.ne', one_smul]; abel
  · refine segment_in_capsule hp (by simpa using hρ)
      (along_mem_segment hL (dist_nonneg' hv.1 hdt k) ?_)
    rw [← hd]; exact dist_mono hv.1 hdt hk

/-- Shaky hands: aiming off by `u' - u` and rolling `D` instead of `L` still lands within `ρ`. -/
theorem forgiving {p u u' : E} {L D ρ : ℝ} (hu' : ‖u'‖ = 1) (hL : 0 ≤ L)
    (h : L * ‖u' - u‖ + |D - L| ≤ ρ) : ‖(p + D • u') - (p + L • u)‖ ≤ ρ := by
  have e : (p + D • u') - (p + L • u) = L • (u' - u) + (D - L) • u' := by
    simp only [smul_sub, sub_smul]; abel
  rw [e]
  refine (norm_add_le _ _).trans ?_
  rw [norm_smul, norm_smul, hu', mul_one, Real.norm_of_nonneg hL, Real.norm_eq_abs]
  exact h

end Capsule

/-! ## Timing -/
section Timing

/-- A gap that opens once in a cycle opens again after any moment you care to name. -/
theorem gap_returns {P : ℝ} (hP : 0 < P) {opens : ℝ → Prop} (per : ∀ t, opens t → opens (t + P))
    {t₀ : ℝ} (h : opens t₀) (now : ℝ) : ∃ t ≥ now, opens t := by
  have many : ∀ n : ℕ, opens (t₀ + n * P) := by
    intro n
    induction n with
    | zero => simpa using h
    | succ n ih => have := per _ ih; push_cast; convert this using 1; ring
  obtain ⟨n, hn⟩ := exists_nat_gt ((now - t₀) / P)
  refine ⟨t₀ + n * P, ?_, many n⟩
  have := (div_lt_iff₀ hP).1 hn
  simp only [ge_iff_le]; linarith

/-- Checking a gap at samples `δ` apart is enough when every sample has more room than anything
    moving at relative speed `K` can close in half a step. -/
theorem sampled_gap {g : ℝ → ℝ} {K δ : ℝ} (hK : 0 ≤ K) (lip : ∀ s t, |g s - g t| ≤ K * |s - t|)
    {t s : ℝ} (near : |t - s| ≤ δ / 2) (room : K * (δ / 2) < g s) : 0 < g t := by
  have h1 := lip t s
  have h2 : K * |t - s| ≤ K * (δ / 2) := by gcongr
  have h3 := (abs_le.1 (h1.trans h2)).1
  linarith

end Timing

/-! ## Line -/
section Line
variable {E : Type*} [NormedAddCommGroup E] [NormedSpace ℝ E]

/-- `Shot p t q t'`: standing on `p` at `t` there is a shot, taken whenever you like from then on,
    that leaves the ball at rest on `q` at `t'`. `Ride`: the ball does nothing and is carried. -/
structure Game (E : Type*) where
  Shot : E → ℝ → E → ℝ → Prop
  Ride : E → ℝ → E → ℝ → Prop
  Holed : E → Prop

inductive WinsIn (G : Game E) : ℕ → E → ℝ → Prop
  | holed {n p t} : G.Holed p → WinsIn G n p t
  | shot {n p t q t'} : G.Shot p t q t' → WinsIn G n q t' → WinsIn G (n + 1) p t
  | ride {n p t q t'} : G.Ride p t q t' → WinsIn G n q t' → WinsIn G n p t

theorem WinsIn.mono {G : Game E} {m n : ℕ} {p : E} {t : ℝ} (h : WinsIn G m p t) (hmn : m ≤ n) :
    WinsIn G n p t := by
  induction h generalizing n with
  | holed h => exact .holed h
  | shot h _ ih =>
    obtain ⟨k, rfl⟩ : ∃ k, n = k + 1 := ⟨n - 1, by omega⟩
    exact .shot h (ih (by omega))
  | ride h _ ih => exact .ride h (ih hmn)

inductive Leg (E : Type*)
  | shot (w w' : E)
  | ride (w w' : E)

def Leg.start : Leg E → E
  | .shot w _ => w
  | .ride w _ => w
def Leg.stop : Leg E → E
  | .shot _ w' => w'
  | .ride _ w' => w'
def Leg.cost : Leg E → ℕ
  | .shot _ _ => 1
  | .ride _ _ => 0

/-- What the checker establishes for one leg, from anywhere within `ρ` of its start, at any time. -/
def Leg.Checked (G : Game E) (ρ : ℝ) : Leg E → Prop
  | .shot w w' => ∀ p t, ‖p - w‖ ≤ ρ → ∃ q t', ‖q - w'‖ ≤ ρ ∧ G.Shot p t q t'
  | .ride w w' => ∀ p t, ‖p - w‖ ≤ ρ → ∃ q t', ‖q - w'‖ ≤ ρ ∧ G.Ride p t q t'

def Joined : E → List (Leg E) → E → Prop
  | w, [], cup => w = cup
  | w, l :: ls, cup => l.start = w ∧ Joined l.stop ls cup

def strokes (ls : List (Leg E)) : ℕ := (ls.map Leg.cost).sum

structure Verified (G : Game E) (ρ : ℝ) (tee cup : E) (line : List (Leg E)) : Prop where
  joined : Joined tee line cup
  checked : ∀ l ∈ line, l.Checked G ρ
  holed : ∀ p, ‖p - cup‖ ≤ ρ → G.Holed p

/-- A verified line wins from anywhere near its tee, at any time, in at most one stroke a shot. -/
theorem line_wins {G : Game E} {ρ : ℝ} {cup : E} : ∀ {line : List (Leg E)} {w : E},
    Verified G ρ w cup line → ∀ p t, ‖p - w‖ ≤ ρ → WinsIn G (strokes line) p t
  | [], w, h, p, t, hp => by
      have e : w = cup := h.joined
      subst e; exact .holed (h.holed p hp)
  | l :: ls, w, h, p, t, hp => by
      obtain ⟨hs, hj⟩ := h.joined
      have rest : Verified G ρ l.stop cup ls :=
        ⟨hj, fun x hx => h.checked x (List.mem_cons_of_mem _ hx), h.holed⟩
      have hl := h.checked l List.mem_cons_self
      cases l with
      | shot a b =>
        simp only [Leg.start] at hs; subst hs
        obtain ⟨q, t', hq, hshot⟩ := hl p t hp
        have := WinsIn.shot hshot (line_wins rest q t' hq)
        simpa [strokes, Leg.cost, add_comm] using this
      | ride a b =>
        simp only [Leg.start] at hs; subst hs
        obtain ⟨q, t', hq, hride⟩ := hl p t hp
        have := WinsIn.ride hride (line_wins rest q t' hq)
        simpa [strokes, Leg.cost] using this

/-- Blown up, drowned or flattened, a ball goes back to a checkpoint on the line. From any of them
    the hole is still won, in no more strokes than the line has left. -/
theorem checkpoint_wins {G : Game E} {ρ : ℝ} {tee cup : E} {before after : List (Leg E)} {w : E}
    (hj : Joined w after cup) (h : Verified G ρ tee cup (before ++ after)) (p : E) (t : ℝ)
    (hp : ‖p - w‖ ≤ ρ) : WinsIn G (strokes after) p t :=
  line_wins ⟨hj, fun l hl => h.checked l (List.mem_append_right _ hl), h.holed⟩ p t hp

/-- What going out can cost you: the strokes between the checkpoint behind and where you were. -/
theorem loss_bounded {before after : List (Leg E)} :
    strokes (before ++ after) - strokes after = strokes before := by
  simp [strokes]

/-- `Survives G Attack k n p t`: standing on `p`, a ball can be holed in `n` strokes even if the other
    players get `k` attacks in, whenever and at whomever they like. An attack may land after any shot
    or ride, whatever the shot was going to do, and leaves the ball somewhere `Attack` allows. -/
inductive Survives (G : Game E) (Attack : E → E → Prop) : ℕ → ℕ → E → ℝ → Prop
  | holed {k n p t} : G.Holed p → Survives G Attack k n p t
  | shot {k n p t q t'} : G.Shot p t q t' → Survives G Attack k n q t' →
      (∀ j, j < k → ∀ x s, Attack p x → Survives G Attack j n x s) → Survives G Attack k (n + 1) p t
  | ride {k n p t q t'} : G.Ride p t q t' → Survives G Attack k n q t' →
      (∀ j, j < k → ∀ x s, Attack p x → Survives G Attack j n x s) → Survives G Attack k n p t

theorem Survives.mono {G : Game E} {Attack : E → E → Prop} {k m n : ℕ} {p : E} {t : ℝ}
    (h : Survives G Attack k m p t) (hmn : m ≤ n) : Survives G Attack k n p t := by
  induction h generalizing n with
  | holed h => exact .holed h
  | shot h _ _ ih ia =>
    obtain ⟨i, rfl⟩ : ∃ i, n = i + 1 := ⟨n - 1, by omega⟩
    exact .shot h (ih (by omega)) fun j hj x s hx => ia j hj x s hx (by omega)
  | ride h _ _ ih ia => exact .ride h (ih hmn) fun j hj x s hx => ia j hj x s hx hmn

/-- What the game's rules owe a player: however they are attacked, they end up near some point of the
    line, at most `L` strokes further back than they were. -/
def Fair (Attack : E → E → Prop) (ρ : ℝ) (L : ℕ) (tee cup : E) (line : List (Leg E)) : Prop :=
  ∀ before after w p x, before ++ after = line → Joined w after cup → ‖p - w‖ ≤ ρ → Attack p x →
    ∃ before' after' w', before' ++ after' = line ∧ Joined w' after' cup ∧ ‖x - w'‖ ≤ ρ ∧
      strokes after' ≤ strokes after + L

/-- The chaos theorem: `k` attacks cost at most `k * (L + 1)` strokes on top of the line: the ground
    lost, and the shot each one spoiled. -/
theorem chaos_bounded {G : Game E} {Attack : E → E → Prop} {ρ : ℝ} {L : ℕ} {tee cup : E}
    {line : List (Leg E)} (hv : Verified G ρ tee cup line) (hf : Fair Attack ρ L tee cup line) (k : ℕ) :
    ∀ (after before : List (Leg E)) (w p : E) (t : ℝ), before ++ after = line → Joined w after cup →
      ‖p - w‖ ≤ ρ → Survives G Attack k (strokes after + k * (L + 1)) p t := by
  induction k using Nat.strong_induction_on with
  | _ k ihk =>
  intro after
  induction after with
  | nil =>
    intro before w p t _ hj hp
    have e : w = cup := hj
    subst e; exact .holed (hv.holed p hp)
  | cons l ls ih =>
    intro before w p t hb hj hp
    obtain ⟨hs, hj'⟩ := hj
    have hl : l.Checked G ρ := hv.checked l (by rw [← hb]; simp)
    have next : (before ++ [l]) ++ ls = line := by simpa using hb
    have hit : ∀ j, j < k → ∀ x s, Attack p x →
        Survives G Attack j (strokes ls + k * (L + 1)) x s := by
      intro j hj x s hx
      obtain ⟨b', a', w', hb', hw', hx', hL⟩ := hf before (l :: ls) w p x hb ⟨hs, hj'⟩ hp hx
      refine (ihk j hj a' b' w' x s hb' hw' hx').mono ?_
      have e : strokes (l :: ls) = l.cost + strokes ls := by simp [strokes]
      have c : l.cost ≤ 1 := by cases l <;> simp [Leg.cost]
      have m : (j + 1) * (L + 1) ≤ k * (L + 1) := Nat.mul_le_mul_right _ hj
      rw [Nat.add_mul] at m
      omega
    cases l with
    | shot a b =>
      simp only [Leg.start] at hs; subst hs
      obtain ⟨q, t', hq, hshot⟩ := hl p t hp
      have := Survives.shot hshot (ih _ b q t' next hj' hq) hit
      have e : strokes (Leg.shot a b :: ls) + k * (L + 1) = strokes ls + k * (L + 1) + 1 := by
        simp [strokes, Leg.cost]; omega
      rw [e]; exact this
    | ride a b =>
      simp only [Leg.start] at hs; subst hs
      obtain ⟨q, t', hq, hride⟩ := hl p t hp
      have := Survives.ride hride (ih _ b q t' next hj' hq) hit
      simpa [strokes, Leg.cost] using this

end Line

/-! ## Search -/
section Search
variable {Hole : Type*}

/-- Keep a candidate only if the checker passes it and it is wilder than what we have. -/
def climb (check : Hole → Bool) (wild : Hole → ℕ) (vary : ℕ → Hole → Hole) : ℕ → Hole → Hole
  | 0, h => h
  | n + 1, h =>
    let c := vary n h
    climb check wild vary n (if check c && decide (wild h < wild c) then c else h)

theorem climb_checked (check : Hole → Bool) (wild : Hole → ℕ) (vary : ℕ → Hole → Hole) :
    ∀ n h, check h = true → check (climb check wild vary n h) = true
  | 0, _, hh => hh
  | n + 1, h, hh => by
      simp only [climb]
      apply climb_checked
      split
      · rename_i hc; simp only [Bool.and_eq_true] at hc; exact hc.1
      · exact hh

theorem climb_wilder (check : Hole → Bool) (wild : Hole → ℕ) (vary : ℕ → Hole → Hole) :
    ∀ n h, wild h ≤ wild (climb check wild vary n h)
  | 0, _ => le_rfl
  | n + 1, h => by
      simp only [climb]
      refine le_trans ?_ (climb_wilder check wild vary n _)
      split
      · rename_i hc; simp only [Bool.and_eq_true, decide_eq_true_eq] at hc; exact hc.2.le
      · exact le_rfl

/-- Whatever `vary` throws at it, what the generator returns can be won. -/
theorem generated_wins {E : Type*} [NormedAddCommGroup E] [NormedSpace ℝ E]
    (game : Hole → Game E) (ρ : ℝ) (tee cup : Hole → E) (line : Hole → List (Leg E))
    (check : Hole → Bool)
    (sound : ∀ h, check h = true → Verified (game h) ρ (tee h) (cup h) (line h))
    (wild : Hole → ℕ) (vary : ℕ → Hole → Hole) (n : ℕ) (seed : Hole) (h0 : check seed = true)
    (hρ : 0 ≤ ρ) (t : ℝ) :
    let h := climb check wild vary n seed
    WinsIn (game h) (strokes (line h)) (tee h) t := by
  intro h
  exact line_wins (sound h (climb_checked check wild vary n seed h0)) _ _ (by simpa using hρ)

end Search
end Golf

#print axioms Golf.leg_shot
#print axioms Golf.checkpoint_wins
#print axioms Golf.generated_wins
#print axioms Golf.sampled_gap
#print axioms Golf.stops
#print axioms Golf.chaos_bounded
