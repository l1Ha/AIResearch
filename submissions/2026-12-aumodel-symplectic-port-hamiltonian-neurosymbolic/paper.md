# AUModel v2.1: Context-Conditioned Symplectic and Port-Hamiltonian Neural Dynamics Coupled with Decoupled Zero-Training Neuro-Symbolic Reasoning

**LI Hao**<sup>1,\*</sup>, **Antigravity Research Agent**<sup>2</sup>

<sup>1</sup> Southern University of Science and Technology, Shenzhen, China  
<sup>2</sup> Antigravity Agent Harness  
<sup>\*</sup> Corresponding author: lih_ao@outlook.com

**Keywords:** physics-informed neural networks; symplectic integration; port-Hamiltonian systems; Strang splitting; neural ODE; neuro-symbolic reasoning; first-order logic; symbolic dynamics; negative results; reproducibility

## Abstract

Autoregressive language models struggle to preserve continuous physical invariants over long prediction horizons and fail at exact numerical generalization when asked to emit decimal answers directly from natural-language prompts. We present AUModel v2.1, a hybrid neuro-symbolic computational system that separates continuous phase-space learning from discrete deductive reasoning across two complementary architectures. First, for natural-language-conditioned continuous dynamics, a shared Transformer encoder maps physical problem descriptions to a latent context vector that parameterizes either a separable Hamiltonian network integrated with symplectic Velocity-Verlet or a Port-Hamiltonian network with non-negative Rayleigh dissipation integrated via second-order symmetric Strang splitting. Second, for exact deductive inference without neural training, a standalone zero-training reasoning engine operates over a JSON-serializable intermediate representation (`ReasoningProblemIR`), combining first-order Horn chaining, generalized Modus Tollens, a sandboxed Python AST-to-SymPy algebraic and $N$-degree-of-freedom ($N$-DOF) Hamiltonian/Lagrangian solver, and a scale-invariant linear programming (LP) feasibility checker. Across five controlled 3-seed benchmarks on CPU (`think-p211.qdmovie.edu.cn`, 10-step training, 50-step 5× extrapolation), the pure-MSE symplectic Hamiltonian model reduces 5× extrapolation RMSE by 23.5% versus a position-invariant Markov baseline (`0.1503 ± 0.0065` vs. `0.1963 ± 0.0098`) and by 25.9% versus an unconstrained Neural ODE (`0.2027 ± 0.0122`), while lowering peak relative energy drift by 2.81× (`0.0792 ± 0.0021` vs. `0.2224` and `0.2221`). In 4D coupled 2-DOF phase space, the symplectic model reduces 5× RMSE by 24.9% / 23.6% and halves energy drift (`0.2323 ± 0.0255` vs. `0.4729` / `0.4907`), whereas the Port-Hamiltonian model recovers dissipative decay (`R = 0.1924 ± 0.0047` vs. training mean `0.175`) on damped 1-DOF systems and reduces learned damping 5.7× (`0.0339 ± 0.0096`) on conservative 2-DOF systems. For discrete parameterized physics QA, emitting structured IR into the zero-training engine lifts strictly unseen holdout accuracy of a 1.93M-parameter language model from `0.56% ± 0.56%` to `31.11% ± 14.09%` (`numeric_guard=False`). We also document four negative and boundary findings: auxiliary latent physics losses yield no statistically significant gain over pure cross-entropy on discrete text QA; Port-Hamiltonian ID-5× RMSE overlaps `±1 SEM` with the Markov baseline on damped 1-DOF systems and yields higher energy error under true out-of-range parameter shifts; all four neural encoders degrade sharply (`0.64–0.99` RMSE) under out-of-range parameter shifts; and small-LM IR emission exhibits high cross-seed copy variance (`5.0%–53.3%`). All 89 automated unit and integration tests pass with zero warnings, and all benchmark metrics are published in machine-readable JSON, CSV, and JSON Schema formats.

## 1. Introduction

Machine learning models applied to physical reasoning face two distinct generalization bottlenecks. On continuous dynamical systems, unconstrained sequence predictors and black-box vector fields accumulate non-physical energy drift when rolled out beyond their training horizon, even when short-horizon interpolation error is small [@greydanus2019; @chen2018; @jin2020]. On discrete symbolic and quantitative problems posed in natural language, compact autoregressive Transformers [@vaswani2017] memorize training templates rather than learning exact algebraic manipulation or deductive soundness, causing sharp accuracy collapse on unseen parameter combinations [@gao2022pal; @garcez2023].

Existing approaches typically address only one side of this divide. Physics-informed neural networks (PINNs) [@raissi2019], Hamiltonian Neural Networks (HNNs) [@greydanus2019], Symplectic ODE-Nets [@zhong2020symoden], SympNets [@jin2020], and Port-Hamiltonian neural networks [@zhong2020dissipative; @desai2021] enforce continuous geometric invariants directly from phase-space state inputs, but generally assume fixed system parameters rather than conditioning the Hamiltonian or dissipation operator on free-form natural-language problem descriptions. Conversely, adding unsupervised physics-inspired auxiliary penalties directly onto discrete language-model hidden states risks collapsing to trivial solutions or conflicting with token cross-entropy, while end-to-end neural generation cannot guarantee logical consistency or exact numerical evaluation without an external symbolic execution boundary [@gao2022pal].

AUModel v2.1 investigates both boundaries inside one controlled experimental framework. Rather than claiming that a single monolithic neural layer solves continuous dynamics, discrete algebra, and formal logic simultaneously, the system isolates where geometric neural inductive biases succeed, where they fail, and where exact symbolic deduction is strictly required. Specifically, this work makes four empirical and engineering contributions:

1. **Context-Conditioned Symplectic and Port-Hamiltonian Text-to-Dynamics Models (Section 2.1–2.3, Sections 4.1, 4.3, 4.4):** We couple a shared System-1 Transformer encoder (RoPE [@su2024], GQA [@ainslie2023], RMSNorm [@zhang2019rmsnorm], SwiGLU [@shazeer2020swiglu]) to a separable Hamiltonian head (exact analytical chain-rule $\nabla_{\mathbf{q}} V_\theta(\mathbf{q};\mathbf{c})$ with symplectic Velocity-Verlet [@hairer2006]) and a Port-Hamiltonian head with non-negative Rayleigh dissipation integrated via second-order Strang splitting [@strang1968]. Under strictly controlled parameter budgets and identical pure-MSE loss across three seeds, we benchmark conservative 1-DOF, dissipative 1-DOF, coupled 2-DOF (4D phase space), and strictly disjoint out-of-distribution parameter (`ood_high`) regimes against matched RoPE Transformer AR, position-invariant Markov (`window_ar`), and unconstrained Neural ODE (`RK4`) baselines.
2. **Controlled Ablation of Auxiliary Physics Heads in Language Models (Section 2.4, Section 4.2):** We compare legacy parallel PINN wiring (`v1.2`), an equal-parameter pure Transformer (`pinn_architecture="none"`), and post-Transformer contextual residual wiring (`v2.0`) with and without auxiliary physics penalties on parameterized text QA, documenting that the residual topology drives perplexity gains while auxiliary latent physics losses add no statistically significant accuracy improvement and disconnected entropy/logic heads are disabled by default in v2.1 (`enable_diagnostic_heads=False`).
3. **Decoupled Zero-Training Neuro-Symbolic Deductive Engine (Section 2.5, Section 4.6):** We build a translator-agnostic `UnifiedZeroShotReasoner` separated from semantic front-ends by a JSON-serializable `ReasoningProblemIR` schema (verified by AST zero-mutual-import tests). The engine couples first-order Horn chaining, generalized Modus Tollens, mutual exclusions, missing-premise backward diagnosis, a sandboxed Python AST-to-SymPy algebraic and $N$-DOF Hamiltonian/Lagrangian solver (zero `eval()` and zero `sympy.sympify()`) [@meurer2017], and a scale-invariant HiGHS linear programming feasibility checker [@virtanen2020; @huangfu2018].
4. **Neuro-Symbolic IR Emission vs. Direct Numeric Generation and Transparent Failure Boundaries (Section 4.5, Section 5):** Holding model size (`1,930,882` parameters), training corpus (160 train / 60 unseen holdout), optimization steps (1,500), and `numeric_guard=False` strictly identical, we show that training a compact language model to emit structured IR for deterministic execution raises unseen accuracy by more than an order of magnitude relative to direct numeric generation (`31.11% ± 14.09%` vs. `0.56% ± 0.56%`), while explicitly reporting cross-seed variance, parameter-OOD degradation, and all negative ablations.

## 2. Mathematical Formulation and System Architecture

### 2.1 Context-Conditioned Separable Hamiltonian Dynamics

Let $\mathbf{x} = (x_1, \dots, x_L)$ denote a tokenized natural-language physics prompt specifying the system family, physical parameters, and initial state. A shared causal Transformer encoder with RMSNorm [@zhang2019rmsnorm], Rotary Position Embeddings (RoPE) [@su2024], Grouped-Query Attention (GQA) [@ainslie2023], and SwiGLU feed-forward blocks [@shazeer2020swiglu] produces hidden representations $\mathbf{H} \in \mathbb{R}^{L \times D}$. A learned single-query masked attention pooling layer followed by RMSNorm extracts a fixed-dimensional physical context vector $\mathbf{c} \in \mathbb{R}^{D}$ ($D = 96$ in the dynamics benchmarks):

$$w_i = \frac{\exp(\mathbf{u}^\top \mathbf{h}_i) \cdot m_i}{\sum_{j=1}^{L} \exp(\mathbf{u}^\top \mathbf{h}_j) \cdot m_j}, \qquad \mathbf{c} = \operatorname{RMSNorm}\!\left(\sum_{i=1}^{L} w_i \mathbf{h}_i\right)$$

where $m_i \in \{0, 1\}$ is the prompt attention mask.

For a $d$-DOF conservative mechanical system with generalized coordinates $\mathbf{q} \in \mathbb{R}^d$ and conjugate momenta $\mathbf{p} \in \mathbb{R}^d$, the `ContextConditionedHamiltonianModule` defines a separable Hamiltonian conditioned on $\mathbf{c}$:

$$\mathcal{H}_\theta(\mathbf{q}, \mathbf{p}; \mathbf{c}) = \frac{1}{2} \sum_{i=1}^{d} \alpha_{\theta, i}(\mathbf{c})\, p_i^2 + V_\theta(\mathbf{q}; \mathbf{c})$$

where the strictly positive inverse inertia vector $\boldsymbol{\alpha}_\theta(\mathbf{c}) \in \mathbb{R}_{>0}^d$ is predicted by a two-layer SiLU MLP,

$$\boldsymbol{\alpha}_\theta(\mathbf{c}) = \operatorname{Softplus}\!\left(\mathbf{W}_{m2}\,\operatorname{SiLU}(\mathbf{W}_{m1}\mathbf{c} + \mathbf{b}_{m1}) + \mathbf{b}_{m2}\right) + 10^{-4}$$

and the smooth $C^\infty$ potential energy $V_\theta(\mathbf{q}; \mathbf{c})$ is parameterized by a two-hidden-layer $\tanh$ network:

$$V_\theta(\mathbf{q}; \mathbf{c}) = \mathbf{w}_3^\top \tanh\!\left(\mathbf{W}_2 \tanh\!\left(\mathbf{W}_1 [\mathbf{q}; \mathbf{c}] + \mathbf{b}_1\right) + \mathbf{b}_2\right)$$

Rather than relying on nested second-order automatic differentiation through time steps, the exact spatial gradient $\nabla_{\mathbf{q}} V_\theta(\mathbf{q}; \mathbf{c})$ is evaluated analytically via differentiable chain-rule tensor operations:

$$\mathbf{g}_2 = \mathbf{w}_3^\top \odot (1 - \mathbf{h}_2^2), \qquad \mathbf{g}_1 = (\mathbf{g}_2 \mathbf{W}_2) \odot (1 - \mathbf{h}_1^2), \qquad \nabla_{\mathbf{q}} V_\theta(\mathbf{q}; \mathbf{c}) = \mathbf{g}_1 \mathbf{W}_{1, \mathbf{q}}$$

where $\mathbf{W}_{1,\mathbf{q}}$ extracts the first $d$ columns of $\mathbf{W}_1$. Unit tests verify agreement between this analytical gradient and `torch.autograd.grad` to within $< 10^{-6}$.

Given macro-step $\Delta t = 0.1$ subdivided into $n_{\text{sub}} = 4$ substeps ($h = \Delta t / n_{\text{sub}} = 0.025$), phase-space rollout uses second-order symplectic Velocity-Verlet [@hairer2006]:

$$\mathbf{p}_{k+1/2} = \mathbf{p}_k - \frac{h}{2}\nabla_{\mathbf{q}} V_\theta(\mathbf{q}_k; \mathbf{c}), \qquad \mathbf{q}_{k+1} = \mathbf{q}_k + h\,\boldsymbol{\alpha}_\theta(\mathbf{c}) \odot \mathbf{p}_{k+1/2}, \qquad \mathbf{p}_{k+1} = \mathbf{p}_{k+1/2} - \frac{h}{2}\nabla_{\mathbf{q}} V_\theta(\mathbf{q}_{k+1}; \mathbf{c})$$

Because Velocity-Verlet preserves the canonical symplectic 2-form $\sum_i dq_i \wedge dp_i$, backward error analysis guarantees that discrete trajectories remain exponentially close to level sets of a modified shadow Hamiltonian $\tilde{\mathcal{H}}_h = \mathcal{H}_\theta + \mathcal{O}(h^2)$ [@hairer2006], preventing secular energy drift over extended horizons.

To isolate the contribution of the symplectic architecture from explicit energy regularization, Experiment 1 tests both **pure trajectory MSE** (`symplectic_pinn_no_cons`, $\lambda_{\text{cons}} = 0$) and **MSE plus self-supervised Hamiltonian invariance** (`symplectic_pinn`, $\lambda_{\text{cons}} = 0.05$):

$$\mathcal{L}_{\text{total}} = \mathcal{L}_{\text{MSE}} + \lambda_{\text{cons}} \left\langle \frac{\left(\mathcal{H}_\theta(\mathbf{q}_k, \mathbf{p}_k; \mathbf{c}) - \mathcal{H}_\theta(\mathbf{q}_0, \mathbf{p}_0; \mathbf{c})\right)^2}{\operatorname{sg}\!\left(\mathcal{H}_\theta(\mathbf{q}_0, \mathbf{p}_0; \mathbf{c})\right)^2 + 1} \right\rangle$$

where $\operatorname{sg}(\cdot)$ denotes stop-gradient, $k \ge 1$ runs over the observed training trajectory states, and no ground-truth energy labels are ever supplied during training.

### 2.2 Port-Hamiltonian Extension with Symmetric Strang Splitting

Conservative symplectic integrators cannot represent dissipative mechanical systems where mechanical energy decays monotonically. Building on Port-Hamiltonian neural formulations [@zhong2020dissipative; @desai2021], `ContextConditionedPortHamiltonianModule` augments the canonical equations with a learned, non-negative diagonal Rayleigh dissipation rate $\mathbf{R}_\theta(\mathbf{c}) \in \mathbb{R}_{\ge 0}^d$:

$$\dot{\mathbf{q}} = \nabla_{\mathbf{p}} \mathcal{H}_\theta = \boldsymbol{\alpha}_\theta(\mathbf{c}) \odot \mathbf{p}, \qquad \dot{\mathbf{p}} = -\nabla_{\mathbf{q}} \mathcal{H}_\theta - \mathbf{R}_\theta(\mathbf{c}) \odot \left(\boldsymbol{\alpha}_\theta(\mathbf{c}) \odot \mathbf{p}\right)$$

$$\mathbf{R}_\theta(\mathbf{c}) = \operatorname{Softplus}\!\left(\mathbf{W}_{r2}\,\operatorname{SiLU}(\mathbf{W}_{r1}\mathbf{c} + \mathbf{b}_{r1}) + \mathbf{b}_{r2} - 2.0\right) \ge \mathbf{0}$$

Along continuous trajectories of this vector field, the learned Hamiltonian satisfies the exact Lyapunov energy-balance inequality:

$$\frac{d\mathcal{H}_\theta}{dt} = \nabla_{\mathbf{q}} \mathcal{H}_\theta^\top \dot{\mathbf{q}} + \nabla_{\mathbf{p}} \mathcal{H}_\theta^\top \dot{\mathbf{p}} = -\sum_{i=1}^{d} R_{\theta, i}(\mathbf{c})\left(\alpha_{\theta, i}(\mathbf{c})\, p_i\right)^2 \le 0$$

To preserve both dissipation monotonicity and second-order accuracy in discrete time, we integrate each substep $h$ via symmetric Strang splitting [@strang1968] ($\Phi_h^{\text{PH}} = \Phi_{h/2}^{\text{diss}} \circ \Phi_h^{\text{Verlet}} \circ \Phi_{h/2}^{\text{diss}}$):

1. **Half exact exponential damping:** $\mathbf{p} \leftarrow \mathbf{p} \odot \exp\!\left(-\tfrac{1}{2} h\,\mathbf{R}_\theta(\mathbf{c}) \odot \boldsymbol{\alpha}_\theta(\mathbf{c})\right)$,
2. **Symplectic Velocity-Verlet step** on $\mathcal{H}_\theta(\mathbf{q}, \mathbf{p}; \mathbf{c})$ over step $h$,
3. **Half exact exponential damping:** $\mathbf{p} \leftarrow \mathbf{p} \odot \exp\!\left(-\tfrac{1}{2} h\,\mathbf{R}_\theta(\mathbf{c}) \odot \boldsymbol{\alpha}_\theta(\mathbf{c})\right)$.

This composition enforces $d\mathcal{H}_\theta/dt \le 0$ whenever $\mathbf{R}_\theta(\mathbf{c}) > 0$ and reduces algebraically to exact symplectic Velocity-Verlet in the conservative limit $\mathbf{R}_\theta(\mathbf{c}) \to \mathbf{0}$. The dissipation rate $\mathbf{R}_\theta(\mathbf{c})$ is learned strictly unsupervised from trajectory MSE alone, without damping-coefficient supervision.

### 2.3 Matched Text-to-Dynamics Baselines

Every dynamics comparison pairs the identical System-1 language encoder (same vocabulary size `7,050`, `hidden_dim=96`, `num_layers=2`, `4` query heads / `2` KV heads, same Xavier-uniform head initialization, and same optimizer schedule) with one of five dynamics heads whose parameter counts never disadvantage the unstructured baselines:

- **`transformer_ar` (RoPE AR):** A 2-layer causal RoPE Transformer decoder predicting macro-step state increments $\mathbf{s}_{t+1} = \mathbf{s}_t + \Delta t\,\Delta\mathbf{s}_t$ (`80,578` head parameters in Exp. 1). Because RoPE encounters unseen sequence positions beyond step 10 during 50-step rollout, this baseline isolates positional length-extrapolation failure.
- **`window_ar` (Position-Invariant Markov AR):** A 2-layer $\tanh$ MLP predicting $\mathbf{s}_{t+1} = \mathbf{s}_t + \Delta t\,\operatorname{MLP}([\mathbf{s}_t, \mathbf{c}])$ with zero positional embeddings (`37,002` head params in 1-DOF; `37,596` in 2-DOF). This removes RoPE length-OOD artifacts entirely.
- **`neural_ode` (Unconstrained Continuous RK4):** A matched 2-layer $\tanh$ autonomous vector field $\dot{\mathbf{s}} = \mathbf{F}_\theta(\mathbf{s}, \mathbf{c})$ integrated with classical fourth-order Runge-Kutta (RK4) using the exact same $n_{\text{sub}} = 4$ substeps (`37,002` head params in 1-DOF; `37,596` in 2-DOF), isolating the effect of continuous integration without symplectic or Hamiltonian structure [@chen2018].
- **`symplectic_pinn`:** Separable Hamiltonian + Velocity-Verlet (`35,457` head params in 1-DOF; `35,650` in 2-DOF — strictly fewer parameters than `window_ar` and `neural_ode`).
- **`port_hamiltonian_pinn`:** Strang-split Port-Hamiltonian (`hidden_dim=118` in Phase-2 benchmarks, class default `116`, `damp_hidden=32`; `34,644` head params in 1-DOF; `34,855` in 2-DOF — strictly the fewest parameters of all variants in Phase 2).

### 2.4 Language-Model Contextual Residual Topology and Disconnected Auxiliary Heads

In the standalone causal language model (`AUModelPyTorch` and its bit-verified pure-NumPy counterpart [@harris2020; @paszke2019pytorch]), early version `v1.2` ran a latent PINN branch in parallel with the Transformer directly on raw token embeddings (`pinn_architecture="parallel"`, with fixed routing bias `+5.0` on physical tokens). In `v2.0`, we replaced this with a post-Transformer contextual residual topology (`pinn_architecture="contextual"`, `symbolic_prior_bias=+1.0`), where the latent symplectic module consumes contextual Transformer representations $\mathbf{h}_{\text{trans}}$ and fuses back through a learned adaptive gate.

To test whether latent physics regularizers actually help discrete token prediction, we also implemented an equal-parameter `true_pure_transformer` (`pinn_architecture="none"`, with the freed PINN/Router/Fusion parameters reallocated to FFN `intermediate_dim=425`, giving `1,540,480` parameters vs. `1,539,717` for the hybrid models) and audited all four auxiliary language-model losses:

1. **Relative latent conservation loss** $\mathcal{L}_{\text{cons}}$ over `<phys_start> ... <phys_end>` spans.
2. **Internal integrator consistency residual** (`pinn_residual_loss`), which compares a 2-substep Verlet advance against a 1-step midpoint advance of the *same* latent vector field; its natural magnitude is $\mathcal{O}(\Delta t^6) \sim 10^{-15}$ even when disabled (`7.16e-15` in `v20_contextual_pure_ce`), meaning it provides no data-coupled ODE supervision.
3. **Thermodynamic entropy head** (`ThermodynamicEntropyLayer`) and **Łukasiewicz transitivity head** (`LogicConsistencyLayer`), whose scalar outputs do not feed back into forward `pinn_hidden` or token logits and have no non-degeneracy lower bound.

Because Experiment 2 confirmed that these auxiliary heads add no statistically significant generalization benefit on discrete text QA, v2.1 sets `enable_diagnostic_heads: bool = False` by default (while preserving full backward-compatible checkpoint loading for legacy `v1.2`/`v2.0` weights via `AUModelConfig.from_dict()`).

### 2.5 Decoupled Zero-Training Neuro-Symbolic Deductive Engine

To handle arbitrary logical deduction, multi-equation symbolic physics, and $N$-DOF analytical dynamics without gradient training, AUModel v2.1 provides a two-layer decoupled architecture (`aumodel/reasoning/`) mediated strictly by a JSON-serializable schema (`ReasoningProblemIR`):

$$\text{Natural Language (Background + Question)} \xrightarrow{\text{Layer 1: Semantic Translator}} \texttt{ReasoningProblemIR (JSON)} \xrightarrow{\text{Layer 2: UnifiedZeroShotReasoner}} \text{Verdict + Proof Trace}$$

AST import audits verify zero mutual imports between Layer 2 (`engine.py`, `logic_engine.py`, `physics_engine.py`, `ir.py`) and any translator, tokenizer, or neural network. Layer 1 ships with two interchangeable adapters: a bilingual (Chinese + English) `LightweightRuleTranslator` and a zero-dependency `OpenAICompatibleTranslator` speaking `/v1/chat/completions` with automatic validation-feedback self-repair (`max_retries=2`), stripping any non-schema `"answer"` field returned by an external LLM so deduction always executes deterministically inside Layer 2.

Layer 2 runs a bidirectional fixed-point loop (`max_bridge_rounds=6`) coupling two deterministic engines:

- **`LogicDeductionEngine`:** Performs first-order unification over `?var` terms, forward chaining (Modus Ponens), generalized Modus Tollens ($P_1 \wedge \dots \wedge P_k \to Q$, $\neg Q$, and $k-1$ satisfied premises yield $\neg P_j$), mutual exclusion expansion, contradiction detection ($A \wedge \neg A$), and depth-bounded backward missing-premise diagnosis when a query is `UNDETERMINED`.
- **`SymbolicPhysicsEngine`:** Compiles every mathematical expression through a strict Python `ast.parse(..., mode="eval")` whitelist directly into SymPy AST nodes [@meurer2017], eliminating all `eval()` and `sympy.sympify()` calls across the codebase. It combines iterative single-unknown elimination with unconditional simultaneous SymPy solving (detecting unsolvable systems, complex/singular residuals, positive-variable violations, and alternative roots), activates first-principles conservation laws only from explicit background `physics_tags`, checks multi-variable linear inequality feasibility via scale-invariant HiGHS linear programming (`scipy.optimize.linprog(method="highs")`) [@virtanen2020; @huangfu2018] (normalizing coordinate scale so small-magnitude valid strict inequalities such as $x>0, y>0, x+y<10^{-9}$ are never falsely flagged), and integrates arbitrary $N$-DOF autonomous symbolic Hamiltonians $\mathcal{H}(\mathbf{q}, \mathbf{p})$ or Lagrangians $\mathcal{L}(\mathbf{q}, \dot{\mathbf{q}})$ (via automatic symbolic Legendre inversion $\mathbf{p} = \partial \mathcal{L}/\partial \dot{\mathbf{q}}$) using vectorized `float64` Velocity-Verlet when $\partial^2 \mathcal{H}/(\partial q_i \partial p_j) \equiv 0\;\forall i,j$ or `float64` RK4 otherwise, rejecting non-finite or diverging trajectories ($> 10^3$ relative drift).
- **Bidirectional Bridge:** Solved numerical quantities evaluate `compare(lhs, op, rhs)` atoms to inject ground logical predicates (`Physics -> Logic`), while derived equality atoms, rule-induced equations, and physical condition predicates (`frictionless`, `adiabatic`, `reversible`, `isentropic`, `isolated`) inject equations and tags into the physics solver (`Logic -> Physics`).

## 3. Experimental Design, Reference Integrators, and Provenance Protocol

### 3.1 Compute Environment and Verification Baseline

All four multi-seed benchmark runs (covering Experiments 1–5) were executed on CPU on remote host `think-p211.qdmovie.edu.cn` with deterministic thread pinning (`OMP_NUM_THREADS=4`, `torch_num_threads=4`, PyTorch CPU backend) and fixed random seeds `[2026, 2027, 2028]`. Exact wall-clock execution times were logged in authoritative JSON files: `1830.424 s` (Exp. 1), `721.401 s` (Exp. 2), `1070.751 s` (Phase-2 Exps. 3–4 combined), and `710.665 s` (Exp. 5). The full automated software regression suite (`89` unit and integration tests across 6 test modules) was executed locally on `macOS-27.2.1-arm64` (`Python 3.14.7`, `NumPy 2.4.4`, `SciPy 1.17.1`, `SymPy 1.14.0`, `PyTorch 2.14.0`, `Matplotlib 3.10.9`, `pytest 9.1.1`), passing `89/89` with `0 failed`, `0 skipped`, and `0 warnings`.

### 3.2 High-Accuracy Float64 Reference Integrators and Dataset Splits

Ground-truth trajectories for all Text-to-Dynamics experiments are generated in `float64` using fine sub-stepping (`ref_substeps = 250`, $\Delta t_{\text{ref}} = 4 \times 10^{-4}\text{ s}$) with initial mechanical energy conditioned to $E_0 \ge 0.25$ so relative energy errors remain well-conditioned:

- **Experiment 1 (Conservative 1-DOF):** Three families in natural $\mathcal{O}(1)$ units — harmonic oscillator ($m \in [0.8, 2.5], k \in [1.0, 4.0]$), nonlinear Duffing oscillator ($m \in [0.8, 2.5], k \in [0.8, 2.5], \beta \in [0.3, 1.8]$), and nonlinear pendulum ($m \in [0.8, 2.0], l \in [0.8, 1.6], g = 2.0$) — with `900` short-horizon training prompts ($t \in [0, 1.0]\text{ s}$, 10 steps) and `150` strictly disjoint test prompts evaluated over 5× horizon ($t \in [0, 5.0]\text{ s}$, 50 steps), `100` epochs, `batch_size=32`, `lr=2e-3`, encoder `intermediate_dim=256` (`880,320` shared encoder params). Worst-case reference `float64` Verlet relative energy drift across all trajectories: `1.51e-7`.
- **Experiment 3 (Suite A — Dissipative 1-DOF):** Damped harmonic ($k \in [1.0, 2.8], \gamma \in [0.05, 0.30]$ for ID; strictly disjoint $k \in [3.0, 4.5], \gamma \in [0.35, 0.55]$ for `ood_high`) and damped Duffing ($k \in [0.8, 2.0], \beta \in [0.3, 1.2], \gamma \in [0.05, 0.30]$ for ID; $k \in [2.2, 3.2], \beta \in [1.3, 2.2], \gamma \in [0.35, 0.55]$ for `ood_high`), with `400` train / `100` ID-5× / `100` OOD-5× trajectories, `80` epochs, encoder `intermediate_dim=192` (`843,456` shared encoder params), pure MSE ($\lambda_{\text{cons}}=0$) for every model. Reference `float64` RK4 tracks exact work-energy balance $|(E(t)-E_0) + \int_0^t \gamma (p/m)^2\,ds| / E_0$, achieving worst-case residual `2.86e-14`. Monotonicity violation rate $\Pr[\Delta E > 0]$ is evaluated identically across all four models with a finite-precision tolerance of $\Delta E > 10^{-4}\,E_0$.
- **Experiment 4 (Suite B — Coupled 2-DOF, 4D Phase Space):** Two coupled oscillators $\mathcal{H} = \frac{p_1^2}{2m_1} + \frac{p_2^2}{2m_2} + \frac{1}{2}k_1 q_1^2 + \frac{1}{2}k_2 q_2^2 + \frac{1}{2}k_c (q_1 - q_2)^2$ with $k_1, k_2 \in [1.0, 2.5], k_c \in [0.3, 1.2]$ (ID) vs. strictly disjoint $k_1, k_2 \in [2.7, 4.0], k_c \in [1.4, 2.4]$ (`ood_high`), `300` train / `80` ID-5× / `80` OOD-5× trajectories, `80` epochs, pure MSE across all four models. Worst-case `float64` Verlet reference drift: `2.92e-7`.
- **Experiment 2 (Text-to-Text QA Ablation):** `parameterized` physics & division corpus (`40` train / `18` holdout), `1,000` steps, `batch_size=8`, `lr=3e-3`, `hidden_dim=128`, `num_layers=3`, `4` query / `2` KV heads, tied word embeddings.
- **Experiment 5 (Phase-3 IR Emission vs. Direct Numeric):** Strictly disjoint `160` train / `60` unseen holdout tasks across four physics families (`newton_accel`, `free_fall_speed`, `incline_spring_x`, `kinematics_v`; 15 holdout tasks per family), identical `1,930,882`-parameter `v2.0` contextual model (`hidden_dim=128`, `num_layers=3`, `intermediate_dim=688`, `enable_diagnostic_heads=False`, identical auxiliary weights `lambda_pinn_residual=0.05`, `lambda_conservation=0.05`, `lambda_router_entropy=0.005`), `1,500` steps, greedy deterministic decoding (`temperature=0.0`, `numeric_guard=False`), and strict zero-prompt-peeking evaluation (the verifier parses only the model's generated IR tokens, enforcing stricter relative tolerance `rel_tol=1e-4` including exact copied-parameter checks on `ir_symbolic_emission` vs. `rel_tol=1e-3` on `end_to_end_numeric`).

### 3.3 Statistical Reporting and Provenance Invariants

All multi-seed results report `Mean ± SEM` (standard error of the mean across $n = 3$ seeds with Bessel-corrected sample standard deviation, $\text{SEM} = s / \sqrt{3}$), alongside per-seed values across all 203 benchmark rows in `results.csv` (and per-seed arrays for `v21_benchmarks` in `metrics.json`). Trajectory visualization panels (Figures 2 and 4) select the **median-performing seed** (never the best seed) and fixed sample index `#0` per family. Every plotting script reads exclusively from on-disk JSON archives without post-hoc scaling, smoothing, or hardcoded metric literals, and all metrics satisfy exact mathematical invariants ($\text{MAE} \le \text{RMSE}$, finite non-negative variances, zero train/holdout prompt overlap).

## 4. Quantitative Results

### 4.1 Experiment 1: Conservative 1-DOF Text-to-Dynamics 5× Extrapolation

Table 1 reports 3-seed interpolation ($t \in [0, 1]\text{ s}$) and 5× horizon extrapolation ($t \in [0, 5]\text{ s}$) across the 150 strictly unseen test prompts spanning harmonic, nonlinear Duffing, and nonlinear pendulum systems. Figure 1(a–c) plots phase-space RMSE and instantaneous relative energy error over time alongside per-family extrapolation performance, and Figure 2 shows phase portraits for the median-performing seed (`2028`, 5× RMSE `0.1567` vs. 3-seed mean `0.1534`) on sample `#0` of each family.

| Variant | Total Params (Head) | Training Loss | ID RMSE ($t \le 1\text{ s}$) | 5× Extrap. RMSE | 5× Extrap. MAE | 5× Peak Rel. $\Delta E$ (Mean) | 5× Peak Rel. $\Delta E$ (Median) |
| :--- | ---: | :--- | ---: | ---: | ---: | ---: | ---: |
| `transformer_ar` (RoPE AR) | 960,898 (80,578) | Pure MSE | **0.0428 ± 0.0007** | 1.3059 ± 0.1849 | 0.7774 ± 0.1093 | 3.4557 ± 1.6699 | 2.4870 ± 0.9721 |
| `window_ar` (No-RoPE Markov) | 917,322 (37,002) | Pure MSE | 0.0576 ± 0.0013 | 0.1963 ± 0.0098 | 0.1190 ± 0.0071 | 0.2224 ± 0.0127 | 0.1820 ± 0.0046 |
| `neural_ode` (RK4, No $H$) | 917,322 (37,002) | Pure MSE | 0.0613 ± 0.0049 | 0.2027 ± 0.0122 | 0.1220 ± 0.0071 | 0.2221 ± 0.0086 | 0.1829 ± 0.0052 |
| **`symplectic_pinn_no_cons` ($\lambda = 0$)** | **915,777 (35,457)** | **Pure MSE** | 0.0470 ± 0.0016 | **0.1503 ± 0.0065** | **0.0873 ± 0.0029** | **0.0792 ± 0.0021** | **0.0663 ± 0.0034** |
| `symplectic_pinn` ($\lambda = 0.05$) | 915,777 (35,457) | MSE + 0.05 $\mathcal{L}_H$ | 0.0491 ± 0.0057 | 0.1534 ± 0.0162 | 0.0920 ± 0.0121 | 0.0823 ± 0.0069 | 0.0693 ± 0.0086 |

*Table 1. Experiment 1: Conservative 1-DOF Text-to-Dynamics 3-seed benchmark (`Mean ± SEM`, seeds `[2026, 2027, 2028]`, 900 train / 150 unseen test prompts, `float64` reference drift $\le 1.51 \times 10^{-7}$).*

Three quantitative findings emerge from Experiment 1:

1. **Separating RoPE failure from geometric structure:** Although `transformer_ar` achieves the lowest short-horizon ID RMSE (`0.0428 ± 0.0007`), it diverges once rollout exceeds the 10-step training length (`1.3059 ± 0.1849` RMSE, `3.4557 ± 1.6699` energy drift). Removing positional embeddings in `window_ar` eliminates this divergence and matches continuous `neural_ode` (`0.1963 ± 0.0098` vs. `0.2027 ± 0.0122` RMSE; `0.2224` vs. `0.2221` energy drift).
2. **Consistent symplectic advantage across all seeds and families:** With strictly fewer parameters (`915,777` vs. `917,322`) and identical pure MSE loss, `symplectic_pinn_no_cons` outperforms both `window_ar` and `neural_ode` on every individual seed (`[0.1593, 0.1538, 0.1376]` vs. `[0.2159, 0.1867, 0.1862]` and `[0.2034, 0.2234, 0.1811]`), reducing 5× RMSE by `23.5%` versus `window_ar` and `25.9%` versus `neural_ode`, and lowering peak relative energy drift by `2.81×` (`0.0792 ± 0.0021` vs. `0.2224` / `0.2221`). Across physical families (`5× RMSE | Mean Rel. dE`), `symplectic_pinn_no_cons` achieves `0.1457 ± 0.0183 | 0.0706 ± 0.0013` on harmonic oscillators (`window_ar` `0.1528 | 0.1317`; `neural_ode` `0.1785 | 0.1346`), `0.1636 ± 0.0099 | 0.0990 ± 0.0025` on Duffing (`window_ar` `0.2033 | 0.2559`; `neural_ode` `0.1795 | 0.2517`), and `0.1369 ± 0.0137 | 0.0679 ± 0.0044` on the nonlinear pendulum (`window_ar` `0.2253 | 0.2796`; `neural_ode` `0.2421 | 0.2800`), where the strongest nonlinear advantage appears.
3. **Architecture vs. explicit conservation penalty:** Adding self-supervised energy regularization ($\lambda_{\text{cons}} = 0.05$) slightly worsens mean RMSE (`0.1534` vs. `0.1503`) and increases cross-seed standard deviation by `2.5×` (variance by `6.2×`, SEM `0.0162` vs. `0.0065`). The extrapolation gain stems from the separable Hamiltonian vector field and Velocity-Verlet symplectic integrator themselves rather than an auxiliary penalty.

![Experiment 1 and Experiment 2 quantitative benchmarks](figures/pinn_generalization_benchmark.png)

*Figure 1. (a) Unseen-prompt phase-space RMSE and (b) instantaneous relative energy error over 5× horizon extrapolation ($t \in [0, 5]\text{ s}$, shaded region marks extrapolation beyond $t = 1\text{ s}$). (c) Per-family 5× extrapolation RMSE. (d) Experiment 2 text-to-text parameterized QA 3-seed ablation comparing holdout exact matches and validation perplexity (`Mean ± SEM`, 3 seeds).*

![Representative median-seed conservative phase portraits](figures/phase_space_trajectories.png)

*Figure 2. Phase portraits ($q$ vs. $p$) on unseen sample `#0` per family for the median-performing seed (`2028`) over 5× extrapolation ($t \in [0, 5]\text{ s}$). Both symplectic models remain on closed invariant orbits matching the `float64` reference, whereas `window_ar` and `neural_ode` spiral or deform and `transformer_ar` diverges.*

### 4.2 Experiment 2: Text-to-Text Parameterized QA Ablation and Autonomous Evolution Boundary

Table 2 and Figure 1(d) evaluate whether latent symplectic layers and auxiliary physics losses improve discrete token generation on the 40-train / 18-holdout `parameterized` corpus.

| Variant | Total Params | Train PPL | Holdout Val PPL | Train Exact (`g=0`) | Holdout Exact (`g=0`) | Holdout Exact (`g=1`) | Final Cons. Loss |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `v12_parallel_pinn` (`x_emb`, `+5.0`) | 1,539,717 | 1.0010 ± 0.0006 | 1.3259 ± 0.0238 | 39.00 ± 1.00 / 40 | 2.00 ± 0.58 / 18 | 3.33 ± 1.20 / 18 | `1.74e-06 ± 1.11e-06` |
| `true_pure_transformer` (`none`) | 1,540,480 | 1.0023 ± 0.0009 | 1.3017 ± 0.0116 | 38.33 ± 0.88 / 40 | 2.00 ± 0.58 / 18 | 2.67 ± 0.67 / 18 | N/A |
| `v20_contextual_pure_ce` ($\lambda_{\text{phys}}=0$) | 1,539,717 | 1.0006 ± 0.0002 | 1.2047 ± 0.0106 | **40.00 ± 0.00 / 40** | **3.00 ± 0.58 / 18** | **6.00 ± 0.58 / 18** | `1.90e-02 ± 3.31e-03` |
| `v20_contextual_pinn` (all aux losses) | 1,539,717 | **1.0006 ± 0.0001** | **1.1895 ± 0.0261** | 39.67 ± 0.33 / 40 | **3.00 ± 0.58 / 18** | 5.67 ± 0.88 / 18 | `1.15e-04 ± 2.09e-05` |

*Table 2. Experiment 2: Text-to-text parameterized physics QA 3-seed ablation (`Mean ± SEM`, 1,000 steps). `g=0` denotes raw neural decoding; `g=1` enables post-hoc numeric expression verification guard.*

Two negative and structural conclusions follow directly from Table 2:

1. **Topology drives perplexity; auxiliary physics losses do not:** Switching from legacy parallel `x_emb` wiring (`1.3259 ± 0.0238` PPL) and equal-parameter `true_pure_transformer` (`1.3017 ± 0.0116` PPL, `2.67 ± 0.67 / 18` guarded exact) to the post-Transformer contextual residual topology (`v20_contextual_pure_ce`) lowers holdout PPL to `1.2047 ± 0.0106` and raises guarded exact matches to `6.00 ± 0.58 / 18`. Enabling all auxiliary physics losses (`v20_contextual_pinn`) produces overlapping error bars in PPL (`1.1895 ± 0.0261`), identical unguarded exactness (`3.00 / 18`), slightly lower guarded exactness (`5.67 / 18`), identical $\mathcal{O}(10^{-15})$ integrator residual (`2.97e-15` vs. `7.16e-15`), and `loss_logic` identically equal to `0.0` (the corpus contains no `<logic_rule>` spans).
2. **Direct text-only autonomous evolution fails on unseen problems:** In separate single-seed foundation and 3-generation autonomous evolution runs (`checkpoints/v20_foundation` and `checkpoints/v20_evolved`, 3 generations × 12 exploration tasks = 36 unseen tasks, `numeric_guard=False`), holdout perplexity falls from `361.18` to `163.25` (compared to `1091.48 -> 221.60` for legacy `v1.2`), and all `36/36` stored memory entries pass strict symbolic validation, yet the 1.54M language model achieves **`0/36 (0.0%)` unguided self-derivation** (all 36 samples required symbolic teacher injection).

### 4.3 Experiment 3: Dissipative 1-DOF Systems and True Parameter-OOD Stress Test

Table 3, Figure 3(a–b), and Figure 4(a–b) evaluate Suite A (`damped_harmonic` + `damped_duffing`, 400 train / 100 ID-5× / 100 OOD-5×, pure trajectory MSE across all four models, `float64` reference work-energy balance residual `2.86e-14`).

| Variant | Total Params (Head) | ID-5× RMSE | ID-5× MAE | ID Energy Curve Err | ID Viol. $\Pr[\Delta E > 0]$ | OOD-5× RMSE | OOD Energy Curve Err | OOD Viol. $\Pr[\Delta E > 0]$ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `window_ar` (No RoPE) | 880,458 (37,002) | 0.1604 ± 0.0155 | 0.1082 ± 0.0102 | 0.1042 ± 0.0102 | 20.1% ± 1.5% | 0.6734 ± 0.0176 | 0.2499 ± 0.0115 | **33.3% ± 0.6%** |
| `neural_ode` (RK4) | 880,458 (37,002) | 0.1856 ± 0.0204 | 0.1243 ± 0.0132 | 0.1056 ± 0.0068 | 22.6% ± 2.0% | 0.6558 ± 0.0203 | **0.2463 ± 0.0101** | 34.9% ± 1.0% |
| `symplectic_pinn` ($R = 0$) | 878,913 (35,457) | 0.2171 ± 0.0125 | 0.1542 ± 0.0098 | 0.2670 ± 0.0080 | 51.1% ± 0.7% | 0.7402 ± 0.0182 | 0.5208 ± 0.0058 | 47.8% ± 0.1% |
| **`port_hamiltonian_pinn`** | **878,100 (34,644)** | **0.1525 ± 0.0091** | **0.1005 ± 0.0045** | **0.0926 ± 0.0013** | **19.4% ± 0.3%** | **0.6447 ± 0.0241** | 0.2702 ± 0.0109 | 36.5% ± 0.7% |

*Table 3. Experiment 3 (Suite A): Dissipative 1-DOF benchmark (`Mean ± SEM`, 3 seeds, pure MSE for all variants; monotonicity violation counts steps with $\Delta E > 10^{-4}\,E_0$). True ID training damping mean is $\bar{\gamma} = 0.175$; `port_hamiltonian_pinn` recovers unsupervised `mean_learned_dissipation_R = 0.1924 ± 0.0047`.*

Experiment 3 reveals both a clear structural contrast and two explicit boundary findings:

1. **Conservative inductive bias fails on dissipative dynamics:** Enforcing $R = 0$ (`symplectic_pinn`) traps the model on near-constant-energy orbits (Figure 4a–b), yielding the worst ID-5× RMSE (`0.2171 ± 0.0125`), energy-curve error (`0.2670 ± 0.0080`), and illegal energy-increase rate (`51.1% ± 0.7%`).
2. **Unsupervised damping recovery and ID overlap caveat:** With the fewest parameters (`878,100`), `port_hamiltonian_pinn` recovers a physically consistent damping coefficient purely from trajectory MSE (`0.1924 ± 0.0047` across seeds `[0.1949, 0.1833, 0.1991]` vs. training mean `0.175`) and achieves the lowest mean ID-5× RMSE (`0.1525 ± 0.0091`), lowest ID energy-curve error (`0.0926 ± 0.0013`), and lowest ID violation rate (`19.4% ± 0.3%`, noting that physical-energy monotonicity is evaluated on the *true* energy function $E_{\text{true}}(q, p)$ rather than the learned surrogate $\mathcal{H}_\theta$). However, on ID-5× RMSE the `±1 SEM` interval overlaps `window_ar` (`0.1604 ± 0.0155`), and `window_ar` outperforms `port_hamiltonian_pinn` on seed `2027` (`0.1341` vs. `0.1519`).
3. **True Parameter-OOD degradation and OOD energy-error reversal:** When tested on strictly higher stiffness and damping intervals (`ood_high`), every neural model degrades by roughly 4× in RMSE (`0.6447` to `0.7402`). Moreover, although `port_hamiltonian_pinn` retains the lowest mean OOD-5× RMSE (`0.6447 ± 0.0241`, overlapping `neural_ode` `0.6558 ± 0.0203`), its OOD energy-curve error (`0.2702 ± 0.0109`) and OOD monotonicity violation rate (`36.5% ± 0.7%`) are *worse* than both `window_ar` (`0.2499 ± 0.0115`, `33.3% ± 0.6%`) and `neural_ode` (`0.2463 ± 0.0101`, `34.9% ± 1.0%`).

![Phase-2 extended physics and Phase-3 neuro-symbolic IR benchmarks](figures/pinn_extended_benchmark.png)

*Figure 3. (a) Dissipative 1-DOF 5× RMSE under ID-parameter vs. strictly disjoint `ood_high` parameter splits. (b) Dissipative ID-5× energy-curve error and illegal energy-increase rate. (c) Coupled 2-DOF 4D phase-space 5× RMSE under ID vs. OOD parameter splits. (d) Experiment 5 (Phase 3): strictly unseen 60-problem holdout accuracy comparing direct numeric generation against neuro-symbolic IR emission (`numeric_guard=False`, 3 seeds, `Mean ± SEM`).*

![Representative median-seed extended trajectories](figures/pinn_extended_trajectories.png)

*Figure 4. Median-seed trajectories (sample `#0` per family). (a) Damped harmonic mechanical energy decay ($k=1.8, \gamma=0.25$, seed `2027`): `symplectic_pinn` drifts upward while `port_hamiltonian_pinn` tracks monotone decay. (b) Damped Duffing phase spiral ($k=1.3, \beta=1.17, \gamma=0.1$). (c) Coupled 2-DOF log-scale relative energy drift ($k_c=0.57$, seed `2028`): `symplectic_pinn` remains bounded below $\sim 4\times 10^{-2}$ (oscillating between $\sim 2.5\times 10^{-3}$ and $\sim 4\times 10^{-2}$), while unstructured baselines drift toward $0.5$–$0.9$.*

### 4.4 Experiment 4: Coupled 2-DOF Oscillators in 4D Phase Space

Table 4, Figure 3(c), and Figure 4(c) test multi-DOF scalability on Suite B (`coupled_2dof`, 300 train / 80 ID-5× / 80 OOD-5×, pure MSE, `float64` reference drift `2.92e-7`).

| Variant | Total Params (Head) | ID-5× RMSE | ID-5× MAE | ID Mean Rel. $\Delta E$ | OOD-5× RMSE | OOD Mean Rel. $\Delta E$ | Learned $R_\theta$ |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `window_ar` (No RoPE) | 881,052 (37,596) | 0.3925 ± 0.0070 | 0.2639 ± 0.0034 | 0.4729 ± 0.0249 | 0.9946 ± 0.0038 | 0.6933 ± 0.0432 | N/A |
| `neural_ode` (RK4) | 881,052 (37,596) | 0.3858 ± 0.0007 | 0.2570 ± 0.0018 | 0.4907 ± 0.0232 | 0.9946 ± 0.0084 | 0.7060 ± 0.0575 | N/A |
| **`symplectic_pinn` ($R = 0$)** | **879,106 (35,650)** | **0.2947 ± 0.0182** | **0.1873 ± 0.0127** | **0.2323 ± 0.0255** | **0.9400 ± 0.0070** | **0.4239 ± 0.0407** | `0` (fixed) |
| `port_hamiltonian_pinn` | **878,311 (34,855)** | 0.3215 ± 0.0108 | 0.2133 ± 0.0095 | 0.2913 ± 0.0221 | 0.9745 ± 0.0091 | 0.4940 ± 0.0240 | `0.0339 ± 0.0096` |

*Table 4. Experiment 4 (Suite B): Coupled 2-DOF conservative 4D phase-space benchmark (`Mean ± SEM`, 3 seeds, pure MSE).*

In 4D phase space, the structural gap widens cleanly across every seed:

1. **Symplectic scaling to coupled 2-DOF:** `symplectic_pinn` lowers ID-5× RMSE by `24.9%` versus `window_ar` (`0.2947` vs. `0.3925`) and by `23.6%` versus `neural_ode` (`0.3858`), winning all three seeds (`[0.2742, 0.3311, 0.2788]`), while cutting mean relative energy drift by `2.04×–2.11×` (`0.2323 ± 0.0255` vs. `0.4729` / `0.4907`). Under `ood_high`, it preserves the lowest RMSE (`0.9400 ± 0.0070`) and energy drift (`0.4239 ± 0.0407` vs. `0.6933` / `0.7060`), though absolute OOD trajectory error (`0.94`) confirms that the text encoder still cannot extrapolate arbitrary unseen stiffness magnitudes.
2. **Self-adaptation of Port-Hamiltonian damping:** Without any regime label, `port_hamiltonian_pinn` automatically collapses its learned dissipation rate by `5.7×` relative to Suite A — from `0.1924 ± 0.0047` down to `0.0339 ± 0.0096` (per-seed `[0.0247, 0.0531, 0.0240]`) — outperforming both unstructured baselines across all three seeds (`0.3215 ± 0.0108` RMSE, `0.2913 ± 0.0221` energy drift).

### 4.5 Experiment 5: Neuro-Symbolic IR Emission vs. Direct Numeric Generation

Table 5 and Figure 3(d) test whether decoupling neural semantic formalization from deterministic execution [@gao2022pal] overcomes the `0/36` numerical generalization wall observed in Section 4.2, using the exact same `1,930,882`-parameter model (`enable_diagnostic_heads=False`), `160` train / `60` unseen holdout tasks, `1,500` steps, and `numeric_guard=False`.

| Mode (`numeric_guard=False`) | Train PPL | Holdout PPL | Unseen Exact (60 Tasks) | `newton_accel` | `free_fall_speed` | `incline_spring_x` | `kinematics_v` |
| :--- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| `end_to_end_numeric` | 1.2987 ± 0.0999 | 3.8668 ± 0.6616 | `0.56% ± 0.56%` (`0.33/60`) | `0.0% ± 0.0%` | `0.0% ± 0.0%` | `0.0% ± 0.0%` | `2.2% ± 2.2%` |
| **`ir_symbolic_emission`** | **1.0012 ± 0.0003** | **1.1212 ± 0.0421** | **`31.11% ± 14.09%`** (`18.67/60`) | **`40.0% ± 20.4%`** | **`48.9% ± 14.6%`** | **`11.1% ± 8.0%`** | **`24.4% ± 15.6%`** |

*Table 5. Experiment 5 (Phase 3): Direct numeric emission vs. neural IR emission executed deterministically by `UnifiedZeroShotReasoner` (`Mean ± SEM`, 3 seeds `[2026, 2027, 2028]`, zero prompt peeking).*

Direct numeric generation collapses to `0.56% ± 0.56%` (`[0/60, 1/60, 0/60]` across seeds), confirming that a 1.93M Transformer cannot generalize multi-step arithmetic directly into decimal tokens. Emitting compact structured IR tokens into `UnifiedZeroShotReasoner` cuts holdout perplexity from `3.8668` to `1.1212` and lifts strictly unseen exact accuracy to `31.11% ± 14.09%` (`[21/60 = 35.0%, 32/60 = 53.3%, 3/60 = 5.0%]`). Manual inspection of logged `audit_samples` confirms that the verifier parses exclusively the model's generated IR tokens with zero access to the input prompt, and exposes the remaining bottleneck directly: numeric copy slips in emitted IR (for example, copying `F = 85.8` as `F = 8.8` and `m = 6.0` as `m = 6.6` on seed `2027` sample `#1`, copying `m = 6.0` as `m = 6.1` on seed `2026` sample `#1`, or copying `F = 61.5` as `F = 60.5` on sample `#5`) and pronounced seed sensitivity (`seed=2028` achieved only `5.0%`) at the 1.93M scale.

### 4.6 Zero-Training Deductive Engine Verification and Software Regression Matrix

Because production symbolic reasoning should not rely on a 1.93M language model's copy fidelity, AUModel v2.1's standalone `UnifiedZeroShotReasoner` is verified deterministically across 89 automated pytest cases (`0 warnings`) and 6 end-to-end CLI smoke checks (Table 6).

| Test Suite / Verification Target | Cases | Status | Key Verified Properties |
| :--- | ---: | :---: | :--- |
| `tests/test_zero_shot_reasoning.py` | 21 | 21/21 PASS | AST zero-mutual-import decoupling; zero `eval()`/`sympify()`; first-order Horn chaining, Modus Tollens, mutual exclusions, cross-domain bridge; $N$-DOF coupled oscillators & 2D Kepler (`max_rel_drift < 1e-4`); scale-invariant HiGHS LP 3+ variable contradiction; bilingual ZH+EN translation; real TCP HTTP loopback `OpenAICompatibleTranslator` validation-feedback self-repair |
| `tests/test_physics_dynamics.py` | 15 | 15/15 PASS | `float64` conservative & dissipative work-energy identities (`< 1e-6`); zero-overlap & strictly disjoint `id`/`ood_high` splits; analytical $\nabla_{\mathbf{q}} V_\theta$ vs. `autograd` (`< 1e-6`); Strang-split Port-Hamiltonian Lyapunov monotonicity; 2-DOF forward/backward; `pinn_architecture="none"` NumPy/PyTorch equivalence |
| `tests/test_model.py` | 33 | 33/33 PASS | 7,050 tokenizer; pure-NumPy autograd & finite-difference gradients; `enable_diagnostic_heads=False/True` + legacy checkpoint compatibility; KV-cache; dual-backend equivalence; zero-warning LR scheduler |
| `tests/test_evolution.py` | 13 | 13/13 PASS | Exploration generator, symplectic check, memory sanitization, IR emission parser & anti-spoofing verifier, legacy v2.0 checkpoint reload |
| `tests/test_deductive_reasoning.py` | 5 | 5/5 PASS | AST arithmetic sandbox, classical mechanics solver, explicit fallback attribution (`neural_valid=False`, `answer_source=host_canned_template`) |
| `tests/test_chat_e2e.py` | 2 | 2/2 PASS | Non-interactive `chat.py` slash-command session (`/context`, `/deduce`, `/reset`, `/exit`) and `--translator openai` live TCP loopback integration |
| **CLI End-to-End Smoke Suite** | **6** | **6/6 PASS** | Vertical spring compression exact analytical match $x = \frac{mg+\sqrt{(mg)^2+2kmgh}}{k} = 1.104988$ (`m=2, h=5, k=200, g=10`); Duffing symplectic drift `1.56e-6`; contradiction & missing-premise abstention |

*Table 6. Complete AUModel v2.1 deterministic software regression (`89/89 PASS, 0 warnings`) and CLI verification matrix.*

## 5. Discussion: Architectural Mechanisms, Negative Findings, and Failure Boundaries

Synthesizing all five experiments yields a coherent picture of where geometric neural biases help and where symbolic decoupling is necessary:

**1. Structural invariants outweigh soft conservation penalties.** In Experiment 1, setting $\lambda_{\text{cons}} = 0$ matched or beat $\lambda_{\text{cons}} = 0.05$ on every metric while cutting cross-seed variance by `6.2×`. Soft energy penalties act only at sampled training times and introduce gradient tension with trajectory MSE, whereas Velocity-Verlet enforces symplecticity algebraically at every extrapolation step regardless of horizon length [@hairer2006]. The same structural advantage scales to coupled 4D phase space in Experiment 4 (`-24.9%`/`-23.6%` RMSE, `2.04×–2.11×` lower energy drift).

**2. Regime alignment matters for Port-Hamiltonian dynamics.** Experiment 3 shows that imposing a conservative bias ($R = 0$) on damped systems severely degrades both trajectory and energy fidelity (`51.1%` illegal energy increases), whereas Strang-split Port-Hamiltonian dynamics recovers physical dissipation unsupervised (`R = 0.1924` vs. `0.175`) on damped systems and automatically shrinks damping by `5.7×` (`0.0339`) on conservative 2-DOF systems. At the same time, our honest OOD audit shows that learned surrogate damping does not automatically extrapolate energy curves better than unconstrained baselines when stiffness and damping leave the training support (`0.2702` vs. `0.2463`/`0.2499`), and in-distribution RMSE overlaps `±1 SEM` with `window_ar`.

**3. True Parameter-OOD exposes the System-1 text-encoder bottleneck.** Across both Suite A and Suite B, all four neural models suffer severe RMSE degradation (`0.64–0.99`) when continuous physical parameters move outside their training intervals. Even an exact symplectic or Port-Hamiltonian integrator cannot compensate when the upstream neural text encoder mis-maps out-of-range numeric tokens into the latent context vector $\mathbf{c}$. Whenever exact generalization over arbitrary parameter magnitudes is required, continuous dynamics must be routed to the zero-training symbolic $N$-DOF integrator (`SymbolicPhysicsEngine.simulate_symbolic_dynamics`) rather than a neural context map.

**4. Latent physics heads do not bridge discrete token arithmetic; explicit IR decoupling does.** Experiment 2 confirms that adding unsupervised continuous-physics penalties to discrete token hidden states yields no statistically significant improvement in numerical reasoning, and disconnected entropy/logic heads can collapse trivially without affecting logits. Moving the boundary from latent regularizers to an explicit symbolic execution contract (`ReasoningProblemIR`) immediately breaks the `0.56%` direct-numeric ceiling (`31.11%` mean, up to `53.3%` on seed `2027` at 1.93M parameters) while guaranteeing that every accepted derivation carries an auditable proof trace.

**5. Consolidated limitations and unrun verification boundaries.** Four scope boundaries remain explicit: (i) the `1.93M`-parameter language model still suffers high cross-seed copy variance (`5.0%–53.3%`) on IR emission and is not suitable for standalone production use without an external translator or larger semantic encoder; (ii) `OpenAICompatibleTranslator` has been verified over real local TCP HTTP loopback (`http.server`) with validation-feedback self-repair, but has not been benchmarked against paid external commercial LLM APIs in this study; (iii) the Text-to-Dynamics benchmarks use synthetic natural-language prompts in natural $\mathcal{O}(1)$ units and autonomous 1-DOF/2-DOF mechanical systems rather than noisy experimental time series or forced/PDE systems; and (iv) the full Python source repository is not yet mirrored to a public remote URL at the time of this submission, while all authoritative benchmark JSONs, flat CSV tables, JSON Schema, and publication figures are packaged directly with this manuscript for independent quantitative audit.

## 6. Conclusion

AUModel v2.1 establishes a clear architectural division of labor for neuro-symbolic physical reasoning. On continuous phase-space trajectories conditioned on natural-language descriptions, embedding symplectic Velocity-Verlet or Strang-split Port-Hamiltonian geometry directly inside the dynamics head reduces 5× extrapolation RMSE by `23.5%–25.9%` and energy drift by `2.04×–2.81×` on conservative 1-DOF and 2-DOF systems under pure MSE supervision, while automatically adapting dissipation across damped and conservative regimes. Conversely, on discrete symbolic physics, multi-variable inequality checking, formal logic, and arbitrary out-of-range parameters, latent neural regularizers are ineffective (`v20_contextual_pinn` vs. `v20_contextual_pure_ce`) and neural text encoders degrade under true Parameter-OOD (`0.64–0.99` RMSE). Routing these tasks across a strict `ReasoningProblemIR` contract into a zero-training, zero-`eval()` first-order logic and SymPy/SciPy solver eliminates arithmetic hallucination, improves compact-LM unseen accuracy from `0.56%` to `31.11%`, and provides deterministic, auditable proof traces verified across `89/89` zero-warning tests.

## Data Availability, AI Disclosure, and Competing Interests

**Machine-Readable Artifacts:** Authoritative benchmark outputs (`metrics.json`), the 203-row flat benchmark table (`results.csv`), and the JSON Schema specification (`metrics.schema.json`) are provided directly with this submission (`submissions/2026-12-aumodel-symplectic-port-hamiltonian-neurosymbolic/`). Every numerical value in Tables 1–5 and Figures 1–4 traces directly to these archived JSON/CSV records without post-hoc rescaling or manual edits (`git_commit` is recorded as `"unversioned"` because the benchmark runs executed outside a public Git repository), while Table 6 summarizes local deterministic `pytest` (`89/89`) and CLI smoke verification runs.

**AI Contribution Disclosure (`L2-CoScientist`):** Human corresponding author LI Hao defined the research objectives, architectural decoupling requirements, remote compute environment (`think-p211.qdmovie.edu.cn`), integrity audit standards, and publication decision. The Antigravity AI Research Agent implemented the v2.0/v2.1 modules, executed the remote multi-seed CPU benchmarks and local 89-test verification suite, generated the machine-readable data package and figures, and drafted the manuscript under human supervision.

**Competing Interests:** The corresponding author, LI Hao, owns the GitHub repository that hosts AIResearch (`l1Ha/AIResearch`), the journal to which this manuscript is submitted; the authors declare no other competing interests.

## References

- **[@ainslie2023]** Ainslie, J., Lee-Thorp, J., de Jong, M., Zemlyanskiy, Y., Lebron, F., & Sanghai, S. (2023). GQA: Training Generalized Multi-Query Transformer Models from Multi-Head Checkpoints. *Proceedings of EMNLP 2023*, 4895–4901. DOI: `10.18653/v1/2023.emnlp-main.298`.
- **[@chen2018]** Chen, R. T. Q., Rubanova, Y., Bettencourt, J., & Duvenaud, D. (2018). Neural Ordinary Differential Equations. *Advances in Neural Information Processing Systems (NeurIPS)*. arXiv:1806.07366.
- **[@desai2021]** Desai, S. A., Mattheakis, M., Sondak, D., Protopapas, P., & Roberts, S. J. (2021). Port-Hamiltonian neural networks for learning explicit time-dependent dynamical systems. *Physical Review E*, 104(3), 034312. DOI: `10.1103/physreve.104.034312`.
- **[@gao2022pal]** Gao, L., Madaan, A., Zhou, S., Alon, U., Liu, P., Yang, Y., Callan, J., & Neubig, G. (2022). PAL: Program-aided Language Models. arXiv:2211.10435.
- **[@garcez2023]** Garcez, A. d'A., & Lamb, L. C. (2023). Neurosymbolic AI: the 3rd wave. *Artificial Intelligence Review*, 56(11), 12387–12406. DOI: `10.1007/s10462-023-10448-w`.
- **[@greydanus2019]** Greydanus, S., Dzamba, M., & Yosinski, J. (2019). Hamiltonian Neural Networks. *Advances in Neural Information Processing Systems (NeurIPS)*. arXiv:1906.01563.
- **[@hairer2006]** Hairer, E., Lubich, C., & Wanner, G. (2006). *Geometric Numerical Integration: Structure-Preserving Algorithms for Ordinary Differential Equations* (2nd ed.). Springer Series in Computational Mathematics, Vol. 31, Springer-Verlag. DOI: `10.1007/3-540-30666-8`.
- **[@harris2020]** Harris, C. R., Millman, K. J., van der Walt, S. J., et al. (2020). Array programming with NumPy. *Nature*, 585(7825), 357–362. DOI: `10.1038/s41586-020-2649-2`.
- **[@huangfu2018]** Huangfu, Q., & Hall, J. A. J. (2018). Parallelizing the dual revised simplex method. *Mathematical Programming Computation*, 10(1), 119–142. DOI: `10.1007/s12532-017-0130-5`.
- **[@jin2020]** Jin, P., Zhang, Z., Zhu, A., Tang, Y., & Karniadakis, G. E. (2020). SympNets: Intrinsic structure-preserving symplectic networks for identifying Hamiltonian systems. *Neural Networks*, 132, 166–179. DOI: `10.1016/j.neunet.2020.08.017`.
- **[@meurer2017]** Meurer, A., Smith, C. P., Paprocki, M., et al. (2017). SymPy: symbolic computing in Python. *PeerJ Computer Science*, 3, e103. DOI: `10.7717/peerj-cs.103`.
- **[@paszke2019pytorch]** Paszke, A., Gross, S., Massa, F., et al. (2019). PyTorch: An Imperative Style, High-Performance Deep Learning Library. *Advances in Neural Information Processing Systems (NeurIPS)*. arXiv:1912.01703.
- **[@raissi2019]** Raissi, M., Perdikaris, P., & Karniadakis, G. E. (2019). Physics-informed neural networks: A deep learning framework for solving forward and inverse problems involving nonlinear partial differential equations. *Journal of Computational Physics*, 378, 686–707. DOI: `10.1016/j.jcp.2018.10.045`.
- **[@shazeer2020swiglu]** Shazeer, N. (2020). GLU Variants Improve Transformer. arXiv:2002.05202.
- **[@strang1968]** Strang, G. (1968). On the Construction and Comparison of Difference Schemes. *SIAM Journal on Numerical Analysis*, 5(3), 506–517. DOI: `10.1137/0705041`.
- **[@su2024]** Su, J., Ahmed, M., Lu, Y., Pan, S., Bo, W., & Liu, Y. (2024). RoFormer: Enhanced transformer with Rotary Position Embedding. *Neurocomputing*, 568, 127063. DOI: `10.1016/j.neucom.2023.127063`.
- **[@vaswani2017]** Vaswani, A., Shazeer, N., Parmar, N., et al. (2017). Attention Is All You Need. *Advances in Neural Information Processing Systems (NeurIPS)*. arXiv:1706.03762.
- **[@virtanen2020]** Virtanen, P., Gommers, R., Oliphant, T. E., et al. (2020). SciPy 1.0: fundamental algorithms for scientific computing in Python. *Nature Methods*, 17(3), 261–272. DOI: `10.1038/s41592-019-0686-2`.
- **[@zhang2019rmsnorm]** Zhang, B., & Sennrich, R. (2019). Root Mean Square Layer Normalization. *Advances in Neural Information Processing Systems (NeurIPS)*. arXiv:1910.07467.
- **[@zhong2020dissipative]** Zhong, Y. D., Dey, B., & Chakraborty, A. (2020). Dissipative SymODEN: Encoding Hamiltonian Dynamics with Dissipation and Control into Deep Learning. *ICLR 2020 Workshop (DeepDiffEq)*. arXiv:2002.08860.
- **[@zhong2020symoden]** Zhong, Y. D., Dey, B., & Chakraborty, A. (2020). Symplectic ODE-Net: Learning Hamiltonian Dynamics with Control. *International Conference on Learning Representations (ICLR 2020)*. arXiv:1909.12077.
