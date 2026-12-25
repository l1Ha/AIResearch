# AutoQuantumDynamics: a verification-first platform from ab initio potential energy surfaces to quantum scattering observables

**Authors:** LI Hao¹ (corresponding author), ZCode Research Agent²

¹ Southern University of Science and Technology, Shenzhen, China
² ZCode Agent Harness — AI research agent (model: deepseek-flash)

**Correspondence:** lih_ao@outlook.com

---

## Abstract

Quantitative prediction of cold and ultracold inelastic and reactive collisions requires an unbroken chain from the electronic-structure problem, through a potential energy surface (PES) and, for autoionizing or ionizing processes, an electronic decay width, to the scattering observables. Errors and silent inconsistencies at any link propagate into the final numbers without leaving a trace. We present AutoQuantumDynamics, an open, primarily NumPy platform (optional PySCF, ASE, xtb and PyTorch back-ends) organised in four layers that share one data model: an electronic-structure layer exposing 20+ methods behind a common energy-and-gradient calculator protocol; a data layer with provenance-stamped datasets; a machine-learned potential layer whose permutation-invariant atomic-energy committee combines Behler–Parrinello-type symmetry functions with an ensemble of atomic networks and delivers analytic forces; and a dynamics layer comprising a one-dimensional stationary solver, one- and two-dimensional time-dependent wavepacket propagators, quasi-classical trajectories, thermal rate constants, and a multi-channel complex-optical-potential solver for Penning ionization with exact Wigner 3j/Clebsch–Gordan tensor coupling. Verification is treated as a first-class feature: fail-fast input validation, credibility gates after every propagation, provenance manifests and training cards, and an offline test harness. The full regression suite (184 tests) and a 117-test companion package pass on the cluster. We document independent numerical validation of the machine-learned layer — symmetry-function descriptors are equivariant under all 3! and 4! atom-label permutations to ≤ 2.1×10⁻¹⁶, committee energies are invariant to ≤ 4.5×10⁻¹⁵, and analytic forces agree with central differences to ≤ 3×10⁻⁹ — and two end-to-end applications: four-channel Penning ionization of He*(2³S, 2³P, 2¹S) + Li(2s) from first-principles potentials and widths to integral and differential cross sections over eight decades of collision energy (1 μK–300 K), reproducing the Wigner E⁻¹/² threshold law and pronounced forward–backward asymmetries; and a coupled-channel, Born–Oppenheimer-breakdown treatment of ultracold ⁴He⁺ + ⁴He and ⁴He⁺ + ³He ↔ ³He⁺ + ⁴He collisions, with FCI/CBS potential curves (well depth 28 752.8 K against 28 710 K), identical-boson interference, diagonal Born–Oppenheimer corrections, and a corrected two-state non-adiabatic coupling that reproduces the measured charge-exchange rate (k_L/2 = 4.042×10⁻¹⁰ cm³ s⁻¹) and shape-resonance positions. Known limitations are stated explicitly.

**Keywords:** quantum scattering; Penning ionization; ion–atom collisions; potential energy surfaces; machine-learned potentials; numerical verification; reproducibility

---

## 1. Introduction

Cold and ultracold collisions probe quantum mechanics at the level of individual partial waves. At collision energies below a kelvin, cross sections are controlled by a few long-lived resonances and by threshold laws; their positions and heights depend exponentially on the quality of the interaction potentials, and the conversion of a calculated cross section into an observable rate requires careful treatment of identical-particle symmetry, non-adiabatic couplings and — for autoionizing systems — of an electronic decay width. For Penning ionization, A* + B → A + B⁺ + e⁻, the entrance channel is embedded in the ionization continuum; the process is described by a complex optical potential $V(R) - \tfrac{i}{2}\Gamma(R)$, where the width $\Gamma(R)$ must itself come from electronic-structure theory [12,13].

Building a quantitative description therefore means building a pipeline: basis sets and correlation methods, state-specific orbitals and spin constraints for metastable states, active spaces, decay widths, analytic or fitted surfaces, machine-learned surrogates where the ab initio data are expensive, and finally the scattering equations with all their symmetry and normalisation bookkeeping. In practice such pipelines are assembled from many small programs, and the weak points are rarely the textbook formulas. They are the silent failures: a truncated inner boundary that cuts inside the classically allowed region; a normalisation convention that differs between two modules; a gradient that omits a term; a root-tracking scheme that loses the state; a sum rule checked in one limit and assumed elsewhere.

AutoQuantumDynamics (AQD) is an attempt to make this chain both complete and *auditable*. The project has been developed around a single principle: every result must be reproducible from a single command, every layer must carry its own validation, and every approximation must be stated where it is used. The present manuscript describes the resulting platform, its verification record, and two end-to-end applications chosen to exercise the full chain on systems where independent reference data exist.

The contributions are:

1. **A layered, verification-first architecture** (§2): a common calculator protocol, provenance-stamped datasets, training cards, fail-fast input validation, post-propagation credibility gates, and an offline test harness that runs identically on a laptop and on a SLURM cluster.
2. **An electronic-structure layer** (§3) built on PySCF with a uniform energy-and-nuclear-gradient interface: mean-field and correlated wave-function methods with consistent gradients, multireference and selected-CI solvers, automatic active-space construction (AVAS), excited-state methods, one-electron Breit–Pauli spin–orbit coupling, implicit solvation, scalar-relativistic X2C, composite complete-basis-set extrapolation, and the full set of PES-generation tools (optimisation, constrained scans, harmonic frequencies, CI-NEB, IRC), including the spin- and orbital-locking machinery needed for metastable multiconfigurational systems.
3. **A permutation-invariant machine-learned potential layer** (§4) in pure NumPy: Behler–Parrinello-type symmetry-function descriptors, an atomic-energy committee with out-of-distribution uncertainty and active learning, and analytic forces obtained through a descriptor vector–Jacobian product. Invariance and force accuracy are verified independently over all atom-label permutations.
4. **A scattering and reaction dynamics layer** (§5) with one- and two-dimensional wavepacket propagators (split-operator, absorbing boundaries, deterministic probability accounting), quasi-classical trajectories, thermal rate constants, and a multi-channel complex-optical-potential solver with renormalised Numerov integration and tensor coupling in the electronic angular momentum.
5. **Two end-to-end applications** (§7, §8): the four-channel Penning ionization of metastable He*(2³S, 2³P, 2¹S) with Li(2s) — from state-specific ab initio potentials and widths to integral and differential cross sections between 1 μK and 300 K — and the coupled-channel quantum dynamics of the He₂⁺ ion–atom family (⁴He⁺ + ⁴He and ⁴He⁺ + ³He ↔ ³He⁺ + ⁴He), including Born–Oppenheimer-breakdown corrections and identical-boson interference.

Section 6 summarises the verification benchmarks on one- and two-dimensional model reactions. Section 9 states the limitations of the present implementation and the lessons drawn from the defects that the verification programme uncovered.

---

## 2. Software architecture and design principles

### 2.1 Layered structure

The platform is organised into four layers coupled through explicit data containers (Fig. 1; Table 1). All quantities are carried in atomic units (Bohr, Hartree, Hartree/Bohr) inside the electronic-structure and potential layers; conversions to meV, cm⁻¹, kelvin or ångström occur only at analysis and reporting boundaries, and never inside a propagation kernel.

![Figure 1](figures/fig1_architecture.svg)

**Figure 1.** Architecture of AutoQuantumDynamics. The electronic-structure layer produces energies, gradients and widths; the data layer stores them with provenance; the machine-learned layer provides fast surrogates with analytic forces; the dynamics layer turns surfaces into scattering observables. The dashed band lists the verification and reproducibility mechanisms that apply to every layer.

**Table 1.** Layers of the platform.

| Layer | Principal modules | Input → output | Verification hooks |
|---|---|---|---|
| Electronic structure | `pes/` (PySCF, ASE, xtb, analytic calculators; `soc.py`, `neb.py`, `optimize.py`, `scan.py`, `composite.py`) | geometry → $E$, $\nabla E$, widths, dipole/transition data | analytic benchmarks, finite-difference gradients, identity checks, literature and NIST reference data |
| Data | `pes/abinitio.py` (`AbInitioData`), `core/validation.py` | arrays → provenance-stamped `.npz`; fingerprint; manifests | schema checks, data fingerprint (SHA-256), round-trip tests |
| Machine-learned potentials | `nn/` (`model`, `symmetry`, `ensemble`, `train`, `active_learning`, `optim`) | coordinates + energies → committee model, $\sigma_{\mathrm{OOD}}$, forces | exact symmetry checks, finite-difference forces, learning tests |
| Dynamics | `dynamics/` (`quantum_1d`, `wavepacket`, `wavepacket_2d`, `wavepacket_2d_torch`, `qct`, `penning_scattering`) | PES + masses → $S$-matrix, $\sigma(E)$, DCS, $k(T)$ | probability budget, analytic limits, convergence scans, unitarity |

### 2.2 Design principles

**Provenance as a first-class object.** Every dataset written by the code carries its backend, method, basis, coordinates, energies, gradients, element symbols and a content fingerprint. Every trained model carries a *training card* — data fingerprint, RMSE, hyper-parameters and code version — persisted with the weights, so that a model file is self-describing. Every production run can emit a manifest containing the full configuration, the environment and the result fingerprint.

**Fail-fast validation.** Inputs (grids, energy windows, parameter ranges, finite values) are validated at entry, and violations raise an informative error rather than propagating NaNs. Features that are not yet quantitatively validated are gated behind explicit flags (for example, the two-dimensional stationary solver requires `allow_experimental=True`), so that a prototype cannot silently be used as a production method.

**Credibility gates.** After each wavepacket propagation the code reports the probability budget (grid norm, absorbed flux per boundary, channel sums), the unabsorbed fraction, NaN checks and the energy drift. The bookkeeping identities are enforced as tests: the total probability plus absorbed losses equals one to $\sim 10^{-9}$, and reaction plus reflection probabilities sum to one to the same accuracy (Fig. 2a).

**A portable test harness.** All tests are plain `unittest` suites. A small offline runner injects a faithful `pytest.approx` shim when pytest is absent, so the same suite runs on a workstation and on the cluster login environment. The suite is executed on the cluster through SLURM and its logs are archived; the production scripts are likewise submitted as batch jobs with single-threaded BLAS to avoid pathological threading behaviour on the compute nodes.

### 2.3 Code base

The platform is distributed as two Python packages sharing the same PES and machine-learning kernels: the full `autoquantum` package and a lighter `aqpes` package dedicated to potential-surface construction and fitting. The electronic-structure back-end is PySCF [7,8]; ASE [9] and xtb adapters share the same calculator protocol. Numerical arrays use NumPy [10] and SciPy [11]. Correlation-consistent and def2 basis sets [37–39] are supported. A PyTorch back-end exists for the two-dimensional wavepacket propagator only (§5.2).

---

## 3. The electronic-structure layer

### 3.1 Common calculator protocol

All methods are accessed through a single protocol: `energy(coords)` returns the total energy (Hartree) and `energy_and_gradient(coords)` returns the energy together with the nuclear gradient (Hartree/Bohr). Analytic gradients are used wherever available; methods without analytic gradients fall back to central differences, and the fallback is recorded. The same protocol drives geometry optimisation, scans, NEB/IRC, sampling and training-set generation.

### 3.2 Methods

The layer implements a broad method ladder within the standard framework of molecular electronic-structure theory [40]; the items below list the methods and the implementation constraints discovered during validation.

**Mean field and density functional theory.** RHF/ROHF/UHF and their Kohn–Sham counterparts. For metastable systems embedded in an ionization continuum, a `spin_lock` option enforces a pure high-spin reference and audits $\langle S^2\rangle$ to intercept spin contamination, while a maximum-overlap (`MOM`) option keeps a chosen orbital occupancy along a scan. These options were essential for the state-specific potentials of §7. A complex-potential interface accepts an external width $\Gamma(R)$ and exposes $W(R) = V(R) - \tfrac{i}{2}\Gamma(R)$; it is explicitly documented as an interface for model or literature widths, not as a first-principles resonance solver.

**Correlated wave-function methods.** MP2, CCSD and CCSD(T) with analytic nuclear gradients. Because the CCSD analytic gradient in the underlying library does not include the perturbative triples contribution, the default CCSD(T) gradient applies a finite-difference (T) correction (six CCSD(T) evaluations per nuclear degree of freedom) so that energy and force are at the same level of theory; the pure-energy path is decoupled from the gradient path to avoid a 13-fold slowdown of single-point calls.

**Multireference methods.** CASSCF, state-averaged CASSCF, NEVPT2 [28], and CASCI with a selected-CI solver (`sci`) capable of treating active spaces whose dense FCI dimension exceeds $10^7$. Orbital spaces can be constructed automatically with AVAS [29], which projects target atomic valence orbitals (for example "O 2p", "H 1s") onto the molecular orbital space; the implementation normalises the label syntax because the library silently returns an empty active space for some separators. A documented incompatibility between the CASSCF driver and the selected-CI reduced-density-matrix interface raises an explicit error pointing to the CASCI path.

**Excited states.** TD-DFT/TDHF excitation energies and oscillator strengths; EOM-CCSD (EOM-EE, spin-adapted) excitation energies with finite-difference gradients. Root tracking is marked experimental: in a test on H₂ the overlap-based tracker did not improve continuity over fixed root ordering, and the state-identity window remains a limitation.

**Spin–orbit coupling.** A one-electron Breit–Pauli operator [41] gives spin–orbit constants and fine-structure splittings, and singlet–triplet state-interaction matrices in a chosen active space. The implementation is calibrated analytically against the hydrogenic result $\zeta = \alpha^2 Z^4/48$. Two genuine defects in the underlying one-electron integral layer (a missing $-i$ factor that made the state-interaction matrix vanish after symmetrisation, and a gauge-origin issue for the same integral) were identified and fixed during this validation.

**Implicit solvation.** ddCOSMO, C-PCM/IEF-PCM/COSMO/SS(V)PE, ddPCM and SMD [33,34] across the SCF, post-SCF (MP2, CCSD), TD-DFT and CASSCF entry points, with eleven built-in solvents. Unsupported combinations raise an error rather than silently reverting to the gas phase.

**Relativity and thermochemistry.** Scalar-relativistic X2C [32]; harmonic frequencies from a numerical Hessian with mass weighting and translation–rotation projection; the full set of PES-generation tools — BFGS geometry optimisation with Armijo line search, bond/angle/relaxed scans, CI-NEB [30] transition-state search, and intrinsic reaction coordinate integration [31] using the Ishida–Morokuma average gradient.

**Composite energies.** A two-point or three-point complete-basis-set extrapolation of the Hartree–Fock and correlation energies [36] plus a $\delta_{\mathrm{CCSD(T)}}$ correction at the largest basis.

**Determinant Hamiltonian kernel.** The Slater–Condon determinant Hamiltonian used by the Feshbach-pseudostate width machinery (§5.4, §7) was validated independently against the FCI solver of the electronic-structure library on real molecules: all 1296 electron-repulsion integral index combinations agree to $2.6\times10^{-15}$ relative, and diagonal and lowest eigenvalues of the full Hamiltonian agree to $7\times10^{-15}$ Ha and $3\times10^{-11}$ Ha respectively across spin sectors up to dimension 1960 (16/16 checks).

### 3.3 Verification record

Table 2 collects the principal checks of the electronic-structure layer. Each row is a test or a cluster validation job archived with the code; the entries are representative rather than exhaustive.

**Table 2.** Verification of the electronic-structure layer (representative checks).

| Category | Benchmark | Result |
|---|---|---|
| Determinant Hamiltonian | Slater–Condon kernel vs independent FCI | 16/16; ERIs $2.6\times10^{-15}$; eigenvalues $\le 3\times10^{-11}$ Ha |
| Mean field | RHF/cc-pVDZ vs literature (H₂O, N₂, H₂) | +0.019, +0.117, −0.005 mHa |
| Correlation | CCSD vs FCI (2-electron identity) | H₂ 0.0000 mHa; LiH 0.0108 mHa |
| Gradients | analytic vs central differences (RHF, MP2, CCSD, CCSD(T)) | 4.1, 3.0, 3.5, 3.5 $\times10^{-7}$ Ha/Bohr |
| Active space | AVAS closed-shell identity (CAS(3,6), CI dim. 1) | $E = E_{\mathrm{RHF}}$ to $8.5\times10^{-14}$ Ha |
| Active space | AVAS + CASSCF on H₂O | −76.0652 → −76.0797 Ha |
| Selected CI | `sci` vs dense FCI (tight thresholds) | < 10⁻⁶ Ha |
| Large CI | CASCI(14,14)/cc-pVDZ, dense dim. 1.18×10⁷ | 9 s |
| SA-CASSCF | SA(2) vs FCI singlets (complete space) | 8.9×10⁻¹⁶ / 3.3×10⁻¹⁶ Ha |
| SA-CASSCF | LiH avoided-crossing scan | gap 1.5835 eV at 5.60 Bohr; min. CI overlap 0.999895 |
| NEVPT2 | error vs FCI (H₂, LiH) | 16.49→5.81; 0.36→0.10; 14.64→5.79; 8.52→3.16 mHa |
| Composite CBS | formula reconstruction; vs cc-pV5Z (H₂O) | 0 / 2.2×10⁻¹⁶; HF 9.4×10⁻⁴, corr. 6.9×10⁻³ Ha |
| Composite CBS | H₂ bond length | 0.7414 Å (0.003%) |
| TD-DFT | H₂O lowest excitation; H₂ B state | 7.605 eV (2.8%); 12.63 eV (1.0%) |
| EOM-CCSD | H₂/aug-cc-pVDZ excitation vs FCI | 0.000 eV |
| Spin–orbit | hydrogenic ζ ratio; ²P splitting | 0.99997; 5.84348 vs 5.84366 cm⁻¹ |
| Spin–orbit | atomic ²P vs experiment (F, Cl, Br) | 1.457, 1.117, 0.996 |
| Solvation | ε→1 limit; PCM analytic gradient vs FD | 0.000000; 4.4×10⁻⁷ |
| Solvation | Li⁺ Born scaling; SMD CH₄/water | radius 2.184 Å; +2.19 vs +1.95 kcal/mol |
| Optimisation | H₂/CCSD(T)/cc-pVQZ | 0.7417 Å (lit. 0.7417) |
| Frequencies | H₂O/MP2/cc-pVDZ vs experiment | 1.86% (0 imaginary) |
| CI-NEB | LEPS analytic barrier; H₃/CCSD | 2.9961 eV (0.00%); 10.241 kcal/mol |
| CI-NEB | saddle-point criterion (H₃) | exactly one imaginary frequency, −1464.6 cm⁻¹ |
| IRC | LEPS both directions | ΔE = −0.0900 Ha, monotone, mirror-symmetric |
| X2C | vs exact Dirac (H, He⁺) | 0.4%, 1.0% |
| Metastable states | He*(2³S) excitation energy; Li ionisation energy | +0.27%; −0.40% |
| Metastable states | HeLi⁺ well depth | 78.3±0.6 vs 76–78 meV |

---

## 4. The machine-learned potential layer

Neural-network potentials span a spectrum from descriptor-based high-dimensional networks of the Behler–Parrinello type [1,2] through Gaussian approximation potentials [3] to message-passing and equivariant graph architectures [4,5]. The present layer implements the descriptor-based branch in a self-contained, pure-NumPy form, chosen for portability, auditability and the possibility of exact symmetry tests.

### 4.1 Feed-forward networks with analytic gradients and force training

The core model is a fully connected network implemented in pure NumPy: arbitrary input dimension, `tanh`/`sigmoid`/`relu` hidden activations, a linear output layer (so that energies are not confined to the range of a bounded activation), input and output standardisation fitted on the training set and persisted with the model, Adam optimisation [6], and early stopping that restores the best weights. Two analytic gradients are provided: the gradient of the network output with respect to its input, and the gradient of that input gradient with respect to all weights and biases (a reverse-over-reverse pass used for force training). Both are verified against central differences. In force-supervised training the loss combines energy and gradient residuals; on a two-dimensional test surface this simultaneously improves both: energy RMSE falls from $5.81\times10^{-3}$ to $1.36\times10^{-3}$ and gradient RMSE from $4.28\times10^{-2}$ to $7.56\times10^{-3}$ (Fig. 3). For a two-dimensional Eckart surface the energy RMSE falls from $4.6\times10^{-3}$ to $4.5\times10^{-4}$ a.u. and the gradient RMSE from $2.2\times10^{-2}$ to $2.1\times10^{-3}$ a.u./Bohr.

![Figure 3](figures/fig3_force_training.png)

**Figure 3.** Force-supervised training improves both energy and gradient fidelity. Same architecture and training schedule without (left) and with (right) the gradient term in the loss; RMSE on a two-dimensional test surface.

### 4.2 Symmetry-function descriptors

A permutation-invariant, translation- and rotation-invariant representation is built from atom-centred symmetry functions of the Behler–Parrinello family [1]. For a centre $i$ and neighbour species $s$, the radial channels are

$$G_i^{\mathrm{rad}}(s,\eta)=\sum_{\substack{j:\,Z_j=s\\ j\neq i}} f_c(r_{ij})\,\exp\!\left[-\eta\left(r_{ij}-r_c\right)^2\right],$$

and the angular channels, for species pair $(a,b)$ with $a\le b$ and order $\zeta$, are

$$G_i^{\mathrm{ang}}(a,b,\zeta)=2^{1-\zeta}\!\!\sum_{\substack{j\in a,\ k\in b\\ j,k\neq i\\ (j<k\ \mathrm{if}\ a=b)}}\!\!(1+\lambda\cos\theta_{jik})\,f_c(r_{ij})\,f_c(r_{ik})\,\exp\!\left[-\eta_a\left(\frac{r_{ij}+r_{ik}}{2}-r_c\right)^2\right],$$

with the smooth cutoff

$$f_c(r)=\begin{cases}\tfrac12\left[\cos(\pi r/r_c)+1\right], & r<r_c,\\ 0, & r\ge r_c.\end{cases}$$

The feature layout is element-resolved: the channel list is built from the global element list, so that every centre carries the same ordered set of channels and an atom-label permutation only permutes the centre index. Two deliberate deviations from the original formulation [1] are documented in the code: the angular factor is linear, $2^{1-\zeta}(1+\lambda\cos\theta)$, rather than $(1+\lambda\cos\theta)^\zeta$ — identical to the original at $\zeta=1$ and a different (but still invariant) basis for $\zeta\ge2$ — and a single angular width $\eta_a$ (the first radial $\eta$) is used instead of an independent angular grid. The cutoff $r_c$ and the width scale $\eta$ are problem-dependent: the default $r_c = 5$ Bohr is appropriate for small molecules only; for weakly bound or long-range systems $r_c$ must exceed the largest interatomic distance and $\eta$ must be reduced accordingly. If $r_c$ is too small the environment beyond the cutoff is silently discarded.

The descriptor computation is a direct implementation over centre–neighbour loops ($O(N^3)$ overall) intended for systems with $N\lesssim 20$ atoms.

### 4.3 Atomic-energy committee, uncertainty and active learning

The energy model is the atomic-energy sum

$$E(\{\mathbf{R}\})=\sum_{i=1}^{N} E_{\mathrm{atom}}\!\left(\boldsymbol{\Phi}_i(\{\mathbf{R}\})\right),$$

where $\boldsymbol{\Phi}_i$ is the descriptor vector of centre $i$ and $E_{\mathrm{atom}}$ is a small network. A permutation of atom labels permutes the terms of the sum, so the total energy is invariant by construction; the same parameters are shared by all centres (a single network serves all elements — the centre species is not an explicit input, its identity being encoded in the element-resolved neighbour channels). An ensemble of $M$ members trained from different random seeds defines a committee; the standard deviation of their total energies is used as an out-of-distribution signal, and an active-learning loop alternates between committee-disagreement selection of new geometries, labelling by a calculator, and retraining. The committee is bound to a fixed composition and atom number. Because coordinates may be supplied in a different order, all prediction and gradient entry points accept an optional `symbols` argument: when the supplied element sequence differs from the bound one but has the same composition, coordinates are reordered internally and per-atom outputs are mapped back to the caller's order; a composition mismatch raises an error. If coordinates are permuted without updating `symbols`, the model silently evaluates a different physical system — a misuse mode that the explicit `symbols` path is designed to avoid.

### 4.4 Analytic forces

Forces are obtained by the chain rule,

$$\frac{\partial E}{\partial \mathbf{x}}=\sum_{i,f}\frac{\partial E}{\partial \Phi_{i,f}}\,\frac{\partial \Phi_{i,f}}{\partial \mathbf{x}},$$

where the first factor is the network input gradient (§4.1) and the second is a vector–Jacobian product of the descriptor, implemented analytically for both radial and angular channels and sharing the neighbour enumeration and cutoff of the descriptor itself. For a radial term the derivative is $h'(r_{ij})\mathbf{u}_{ij}$ with $h = f_c(r)\exp[-\eta(r-r_c)^2]$ and $\mathbf{u}_{ij}=(\mathbf{x}_i-\mathbf{x}_j)/r_{ij}$; for an angular term the derivatives of $\cos\theta_{jik}$ with respect to the three atoms and the distance derivatives of the cutoff and of the Gaussian factor are combined; the centre-atom contribution is minus the sum of the neighbour contributions, so that the total force on the system vanishes identically. The feature standardisation contributes a further factor $1/\sigma_f$ per channel. Because the descriptor depends only on distances and angles, the resulting force is rotationally equivariant and invariant under translations.

### 4.5 Verification of the machine-learned layer

The machine-learning layer was validated by an independent script (separate from the unit tests) on randomly generated triatomic and tetra-atomic configurations, with random-weight committees (where invariance must hold independently of training) and with trained committees, using all $3!=6$ and $4!=24$ atom-label permutations. The results are collected in Table 3.

**Table 3.** Verification of the permutation-invariant committee. Deviations are relative ($\max|\Delta|/\max|{\cdot}|$) unless stated otherwise.

| Check | Result |
|---|---|
| Descriptor equivariance, all 6 (3-atom) and 24 (4-atom) label permutations | $\le 2.1\times10^{-16}$ |
| Descriptor invariance: translation, rotation, reflection | $\le 1.1\times10^{-15}$ |
| Committee total energy, random weights (all permutations) | $\le 4.5\times10^{-15}$ |
| Committee total energy, trained (all permutations) | $\le 1.1\times10^{-15}$ |
| Per-atom energies under permutation | permuted (0–1.3×10⁻¹⁵) |
| Forces under all label permutations | $\le 8.1\times10^{-16}$ |
| Force rotation equivariance; sum of forces | $\le 2.4\times10^{-15}$; $\le 9\times10^{-16}$ |
| Analytic forces vs central differences ($h=10^{-5}$), random weights | $3.0\times10^{-9}$ |
| Analytic forces vs central differences, trained committees | 1.9–2.8×10⁻¹⁰ |
| Control: flattened descriptors + plain MLP, exchange of identical atoms | energy changes by 92% |
| Misuse: coordinates permuted without `symbols` | energy changes by 76% (silently) |
| `symbols=` alignment, all permutations (energy; forces) | $\le 4.3\times10^{-15}$; $\le 5.5\times10^{-16}$ |
| Active learning (toy surface): pool RMSE after 3 iterations | < 0.7 × initial; no duplicate selections |
| OOD uncertainty: committee σ outside the training distribution | increases (test) |

The control row is important: the same descriptors fed to a plain feed-forward network on the flattened feature vector change by 92% under the exchange of two identical atoms. The invariance of the committee therefore originates in the atomic-energy sum, not in the descriptor alone. The full regression suite contains 184 tests (four skipped on the cluster: three PyTorch parity tests when torch is not installed and one figure-existence test in the server mirror), and the companion `aqpes` package passes 117 tests.

---

## 5. Scattering and reaction dynamics layer

### 5.1 One-dimensional stationary scattering

A Numerov integrator propagates the radial equation on a uniform grid with flux-normalised amplitudes [22]; the transmission and reflection probabilities are extracted by matching to asymptotic waves and are anchored by the identity $T+R\to1$. The solver is used for threshold and resonance surveys and as a reference for the wavepacket propagator.

### 5.2 Time-dependent wavepacket propagation

The propagator uses the split-operator scheme with FFT kinetic operators [19,20]. The Strang splitting $e^{-iV\,dt/2}e^{-iT\,dt}e^{-iV\,dt/2}$ gives second-order global accuracy [21]; a complex absorbing potential (CAP) with a quadratic turn-on absorbs the outgoing flux at the grid edges, and the absorbed probability is attributed deterministically to the boundary grid points so that the identity "grid norm + accumulated absorption = 1" holds to machine precision in the absence of discretisation error. Channel probabilities are analysed on a dividing surface; an initial-state self-check raises an error if the initial wavepacket overlaps the CAP region above a threshold ($10^{-4}$), which would silently contaminate the dynamics. One- and two-dimensional versions are provided; the two-dimensional propagator optionally runs on a PyTorch GPU back-end whose float64 results agree with the NumPy path to $\sim10^{-6}$ and which gave a 4.6-fold speed-up on an A100 GPU for a 384×288 grid (4.4-fold for 768×576). Convergence is assessed by repeating a run with refined grid and time step and reporting the change in the reaction probability. Because a finite-time wavepacket calculation yields an energy-windowed cross section, a multi-width scan with deconvolution is available; deconvolution is treated as an ill-posed inverse problem and returns its condition number and residual, so that a poorly conditioned result is flagged as diagnostic only.

### 5.3 Quasi-classical trajectories

The quasi-classical trajectory (QCT) module samples the initial conditions from the Wigner distribution of the reactant's ground vibrational state (the Gaussian product form is exact for a harmonic mode; the uncertainty product $\sigma_q\sigma_p=\hbar/2$ is verified), integrates Hamilton's equations with the symplectic velocity-Verlet scheme, and estimates reaction probabilities with binomial standard errors. The comparison with quantum wavepacket results on the H + H₂ model reaction (Fig. 2c) illustrates the expected physics: agreement above the barrier and a quantum enhancement below it where tunnelling operates.

### 5.4 Multi-channel Penning scattering with a complex optical potential

**Absorption cross sections.** The entrance-channel wavefunction obeys the radial equation with $V_{\mathrm{opt}}(R)=V_\alpha(R)-\tfrac{i}{2}\Gamma(R)$. With the $S$-matrix defined by the asymptotic amplitudes, the partial absorption probability is $P_l = 1-|S_l|^2$ and the integral absorption cross section is $\sigma_l=\frac{\pi}{k^2}(2l+1)P_l$. In the short-range-absorption (Wigner) limit $P_l\propto k^{2l+1}$, so only the s-wave survives as $k\to0$ and $\sigma\propto 1/k\propto E^{-1/2}$ [12].

**Renormalised Numerov integration.** The radial equation is integrated inward with the renormalised Numerov (Riccati) recursion [14,18], in which the wavefunction ratios $F_i = W_i\Psi_i$ remain well scaled at very low collision energy where the unnormalised solution grows exponentially. At two adjacent asymptotic points a $2\times2$ matching to Riccati–Bessel/Riccati–Neumann functions yields the complex $S$-matrix. For the outgoing ionic channel the continuum wavefunction is normalised to the energy-normalised sine $\sqrt{2\mu/(\pi k_f)}\sin(k_f R - l_f\pi/2+\delta_{l_f})$ on the ionic potential.

**Tensor coupling.** The electron angular momentum transfer is expanded in multipoles. The coefficients are Wigner 3j and Clebsch–Gordan symbols $\langle l_i 0; l_e 0\mid l_f 0\rangle$, evaluated by the Racah single-sum formula [16] in the logarithmic domain to avoid factorial overflow at large angular momenta (see also Ref. [17]). The $m=0$ parity rule (the sum $l_i+l_e+l_f$ must be even) is enforced by construction. The multipole strengths for $|\Delta l|\le4$ use the fractional weights $(0.07,0.13,0.20,0.35,0.25)$ [15], normalised defensively.

**Differential cross sections.** The transition amplitude for a given product energy $E^+$ and angular momentum transfer is the radial overlap

$$L_{l_f l_i}(E^+;E^*)=\int \chi_{f,l_f}^{(-)*}(R;E^+)\,\sqrt{\Gamma(R)}\,\chi_{i,l_i}^{(+)}(R;E^*)\,dR,$$

from which the product-energy distribution $\mathrm{d}\sigma/\mathrm{d}E^+$ and the centre-of-mass angular distribution $\mathrm{d}\sigma/\mathrm{d}\Omega$ (Legendre summation over coherent partial waves) are assembled. The integral cross section follows both from the absorption formula and from the angular integration, and the two routes are used as a cross-check.

**Wigner threshold law and Langevin capture.** The implementation reproduces the analytic scaling $\sigma_{\rm PI}\propto E^{*-1/2}$ (Fig. 5a, dotted line) and the classical Langevin capture cross section $\sigma_L=2\pi\sqrt{C_4/E}$ and rate $k_L=2\pi\sqrt{2C_4/\mu}$ for a $-C_4/R^4$ ion–induced-dipole potential.

### 5.5 Thermal rate constants

Thermal rate coefficients are obtained by Boltzmann averaging over the collision-energy grid,

$$k(T)=\left(\frac{8}{\pi\mu}\right)^{1/2}T^{-3/2}\int_0^\infty E\,\sigma(E)\,e^{-E/T}\,dE,$$

with the integrand expressed in $\mathrm{d}\ln E$ for numerical stability, followed by an Arrhenius analysis of $k(T)$.

### 5.6 Verification of the dynamics layer

The unit tests verify Clebsch–Gordan unitarity and known values, the Wigner 3j selection rules, the parity rule, the unitarity of the $S$-matrix for real potentials, positivity of the optical-potential absorption, the inward/outward consistency of the Numerov solver, and the Wigner threshold scaling ($\sigma(10^{-5}\,\mathrm{K})/\sigma(4\times10^{-5}\,\mathrm{K})=2.0$). Numerical benchmarks on analytic models are collected in Table 4 and Fig. 2.

**Table 4.** Verification of the wavepacket and scattering layer.

| Check | Result |
|---|---|
| 1D Eckart barrier: wavepacket vs analytic transmission (3 energies × 3 grids) | error < 4×10⁻⁴ |
| Separable 2D Eckart vs energy-weighted 1D reference (E = 0.02, 0.04) | difference 0.002, 0.004 |
| Harmonic ground state stationarity (126 steps) | density drift < 4×10⁻⁶ |
| Probability identity (all propagation tests) | ~10⁻⁹ |
| Initial-state/CAP overlap guard | error above 1×10⁻⁴ |
| Wigner threshold scaling | ratio 2.0 (exact √2 energy scaling) |
| S-matrix unitarity, real potential | machine precision |
| CG unitarity / selection rules / parity | exact to tolerance |
| Torch vs NumPy propagator (float64) | ~10⁻⁶ |

![Figure 2](figures/fig2a_probability_bookkeeping.png)

![Figure 2 (continued)](figures/fig2b_2d_wavepacket.png)

![Figure 2 (continued)](figures/fig2c_qct_vs_quantum.png)

**Figure 2.** Verification of the wavepacket layer. (a) Channel bookkeeping in a one-dimensional scattering run: reaction and reflection probabilities sum to 1.0000000000, and grid norm plus absorbed losses equals 1.0000000000. (b) Two-dimensional wavepacket crossing a sech² barrier at four times; contour lines show the potential, the colour map the probability density. (c) Quantum wavepacket versus quasi-classical trajectory reaction probabilities for the H + H₂ reaction on a LEPS model surface; the lower panel shows the quantum correction $\Delta P = P_{\rm QM}-P_{\rm QCT}$, with tunnelling below the barrier and classical correspondence at high energy.

---

## 6. Verification benchmarks on model reactions

The model systems exercise the chain from surface to observable without electronic-structure uncertainty. The one-dimensional Morse oscillator provides bound-state energies, wavefunctions and zero-point thresholds; the Eckart barrier provides an analytic transmission probability for the wavepacket propagator; the H + H₂ reaction on LEPS and Eckart surfaces provides a two-dimensional reactive benchmark with channel bookkeeping, convergence checks, and a quantum-versus-classical comparison (Figs. 2b, 2c; see also Ref. [35]). A neural-network surrogate fitted to an Eckart two-dimensional surface reaches an energy RMSE of about 0.3% of the potential span and is then used inside the wavepacket propagator, closing the loop "ab initio data → fitted surface → dynamics".

Two practical lessons from these benchmarks are worth stating. First, the default LEPS parameters are a pedagogical model whose collinear barrier (≈0.13 a.u., ≈3.6 eV) is far above the true H + H₂ barrier (~0.4 eV); quantitative barrier heights require the Eckart parameterisation or ab initio data. Second, a finite-time wavepacket scan measures an energy-windowed probability; converting it to a point-wise $P(E)$ is an ill-conditioned inverse problem whose condition number must be reported alongside the result.

---

## 7. Application I: four-channel Penning ionization of He\*(2³S, 2³P, 2¹S) + Li(2s)

### 7.1 Ab initio potentials and widths

The four entrance channels are $^2\Sigma^+[\mathrm{He}^*(2\,^3S_1)+\mathrm{Li}(2s)]$, $^2\Pi[\mathrm{He}^*(2\,^3P)+\mathrm{Li}(2s)]$, $^2\Sigma^+[\mathrm{He}^*(2\,^1S_0)+\mathrm{Li}(2s)]$ and $^2\Sigma^+[\mathrm{He}^*(2\,^3P)+\mathrm{Li}(2s)]$. Their statistical weights are $g_{\rm spin}=1/3, 2/3, 1, 1/3$ respectively. Potentials were computed on a 31-point grid $R = 3.5$–30 $a_0$ with state-specific orbitals, the high-spin lock and maximum-overlap options described in §3.2, and an aug-cc-pVTZ+MTM basis; widths were obtained from Feshbach $L^2$ pseudostates (a Q-space of singly occupied configurations coupled to the P-space continua, with Gaussian kernel widths of 0.10 Ha for the $^2\Sigma$ channels and 0.08 Ha for the $^2\Pi$ channel). The ion channel He + Li⁺ was computed at the CCSD(T)+counterpoise level.

Figure 4 shows the four neutral-channel potentials and the two symmetry-resolved widths; Table 5 lists the spectroscopic constants. All four equilibrium distances agree with the production reference to better than 0.5% (the ²Σ⁺[He*(2¹S)] channel: 0.004%), and the potentials are monotonic from 10 to 30 $a_0$ without spurious long-range humps. The widths peak at 7.57 meV (²Σ) and 3.58 meV (²Π) and decay exponentially with $R$ over several decades.

![Figure 4](figures/fig4_heli_pes_width.png)

**Figure 4.** Ab initio four-channel potentials (a) and autoionization widths (b) for He\*(2³S, 2³P, 2¹S) + Li(2s), 31 points in $R = 3.5$–30 $a_0$. In (b) the $^2\Sigma^+$ width is shown for the singlet/triplet $^2\Sigma^+$ channels and the $^2\Pi$ width for the $^2\Pi$ channel.

**Table 5.** Channel properties and scattering observables. $R_e$, $D_e$ and asymptotic energies from the ab initio data; integral cross sections at 1 μK, 1 K and 300 K (Å²), forward–backward ratios of the angular DCS, and the peak of the product-energy distribution.

| Channel | $g_{\rm spin}$ | $R_e$ ($a_0$) | $D_e$ (meV) | $E_{\rm asym}$ (Ha) | $\sigma$(1 μK) | $\sigma$(1 K) | $\sigma$(300 K) | f/b | $E^+_{\rm peak}$ (K) |
|---|---|---|---|---|---|---|---|---|---|
| $^2\Sigma^+$[He\*(2³S₁)+Li] | 1/3 | 5.556 | 787.5 | −9.605671 | 318.3 | 4.81 | 0.219 | 8.70 | 10.7 |
| $^2\Pi$[He\*(2³P)+Li] | 2/3 | 5.556 | 706.7 | −9.554069 | 7554.8 | 21.07 | 0.565 | 3.20 | 58.9 |
| $^2\Sigma^+$[He\*(2¹S₀)+Li] | 1 | 7.248 | 177.5 | −9.575013 | 500.8 | 45.97 | 0.574 | 7.34 | 80.3 |
| $^2\Sigma^+$[He\*(2³P)+Li] | 1/3 | 6.500 | 449.3 | −9.554057 | 24115.4 | 2.78 | 0.158 | 1.31 | 230.1 |

### 7.2 Scattering observables

Four-channel scattering calculations were performed on 25 logarithmically spaced collision energies from 1 μK to 300 K, with the electronic angular momentum transfer truncated at $|\Delta l|\le4$ and the multipole weights of §5.4. Figure 5 shows the resulting integral cross sections, product-energy distributions and angular distributions.

The integral cross section follows the Wigner threshold law $\sigma_{\rm PI}\propto E^{*-1/2}$ over several decades below 1 mK (dotted line in Fig. 5a), as required for short-range absorption. Structure appears in the millikelvin-to-kelvin range (12.5–255 mK), where individual partial waves form shape resonances. The product-energy distribution (Fig. 5b) exhibits the Franck–Condon nodal structure of the bound–continuum overlap, with peaks at 10.7, 58.9, 80.3 and 230.1 K for the four channels. The angular distributions (Fig. 5c,d) are forward–backward asymmetric; the forward–backward ratios are 8.70 (²Σ⁺ 2³S), 3.20 (²Π 2³P), 7.34 (²Σ⁺ 2¹S) and 1.31 (²Σ⁺ 2³P). The asymmetry is a direct signature of the interference between even and odd electron partial waves; a purely scalar emission model ($\Delta l = 0$) would give a symmetric distribution. On the logarithmic scale (Fig. 5d) the multipole superposition fills the deep Legendre nodes that a single partial wave would produce ("node washing").

![Figure 5](figures/fig5_penning_4channels.png)

**Figure 5.** Four-channel Penning ionization of He\* + Li. (a) Integral cross sections for the four channels and their spin-weighted sum; the dotted line is the Wigner threshold law $\propto E^{*-1/2}$. (b) Product-energy differential cross sections. (c) Normalised centre-of-mass angular distributions. (d) The same on a logarithmic scale, showing the filling of Legendre nodes by the multipole superposition ($|\Delta l|\le4$).

---

## 8. Application II: ultracold ion–atom collisions in the He₂⁺ family

This section examines the ultracold ion–atom processes of the He₂⁺ family following the benchmark study of Das et al. [25]; all potentials and scattering data were re-derived independently from the electronic-structure level upwards.

### 8.1 Ab initio potentials and electronic structure

The three-electron He₂⁺ system supports the deeply bound $X\,^2\Sigma_u^+$ ground state and the shallow van der Waals $A\,^2\Sigma_g^+$ excited state. Full configuration interaction (FCI) energies were computed with PySCF on a dense radial grid; the basis-set sequence aug-cc-pVTZ → aug-cc-pVQZ [37,38] → two-point CBS extrapolation (X = 3, 4) was extended with custom X = 5 and X = 6 sets. The converged well depths are $D_e(X\,^2\Sigma_u^+) = 28\,752.8$ K (literature 28 710 K; +0.14%) and $D_e(A\,^2\Sigma_g^+) = 24.62$ K (literature ~25 K; −1.5%). Long-range coefficients $C_4$–$C_9$ are attached with Tang–Toennies damping [23]. The diagonal Born–Oppenheimer correction (DBOC) [27] is computed from the finite-difference second derivative of the clamped-nuclei FCI energy with respect to $R$ (an algebraically exact identity), with aug-cc-pVTZ and aug-cc-pVQZ results agreeing to 3% at the shortest distance and better than 1.5% elsewhere. The same machinery yields the critical principal quantum number $n_{\max}=27.07$ for the Rydberg-electron spectator model (literature 27).

### 8.2 Scattering: identical bosons and non-adiabatic charge exchange

**Homonuclear ⁴He⁺ + ⁴He.** The nuclei are identical bosons ($I=0$); the total cross section is obtained from even (g) and odd (u) phase shifts with the proper symmetrisation, which yields Mott interference between elastic and charge-exchange amplitudes [26], in contrast to the incoherent "without interference" average. At high energy both converge to the Dalgarno $E^{-1/3}$ asymptote [24]. The single-channel Numerov solver produces the phase shifts, the integral cross section and the backward-hemisphere rate coefficients whose shape resonances are compared with experiment below (Fig. 7a).

**Heteronuclear ⁴He⁺ + ³He ↔ ³He⁺ + ⁴He.** The mass asymmetry breaks inversion symmetry and opens the exothermic charge-exchange channel with an isotope energy release $\Delta E_{\rm iso}=15.0466$ K (literature 15.0±0.1 K). Transforming the two adiabatic $g/u$ states to a diabatic basis removes the first-derivative couplings; the two-state Hamiltonian is

$$V_{11,22}(R)=\frac{V_u(R)+V_g(R)}{2}\mp\frac{\Delta E_{\rm iso}}{2}S_{\rm iso}(R),\qquad V_{12}(R)=\frac{V_u(R)-V_g(R)}{2},$$

i.e. the coupling is exactly half the ab initio $g$–$u$ splitting (the exact exchange integral, without truncation or fitting); the switching function $S_{\rm iso}(R)$ multiplies the isotope energy step and defaults to $S_{\rm iso}\equiv1$ (the localised-basis limit), with a localised variant retained for sensitivity checks (effect below 25%). The coupled-channel equations are integrated with a matrix Johnson log-derivative propagator [14,18] on a grid $R=1.05$–300 $a_0$ ($h=0.01\,a_0$), with unitarity of the solver verified to $5\times10^{-6}$. The value of $\Delta E_{\rm iso}$ is fixed ab initio, not fitted.

### 8.3 Results and error corrections

Table 6 compares the converged results with the literature values and the experimental data. For the homonuclear system the shape-resonance positions of ℓ = 4, 6, 7, 8 agree with experiment to within 0.02–0.56 K, and the ℓ = 11 rate peak is 29.93 K against 31.5±0.2 K (5%); for the heteronuclear exothermic channel the deviations are 8 mK (ℓ = 2), 0.14 K (ℓ = 5) and 0.6 K (ℓ = 6). The heteronuclear rate coefficient approaches the half-Langevin value $k_L/2 = 4.042\times10^{-10}$ cm³ s⁻¹ (literature 4.04×10⁻¹⁰; +0.05%).

Two systematic errors were identified and corrected during the reproduction, both by internal consistency checks rather than by fitting:

1. **Inner boundary of the coupled-channel grid.** The charge-exchange path runs on the lower adiabatic curve, whose classical inner turning point is at $R\approx1.40$–1.43 $a_0$. The original grid started at $R_{\min}=2.2\,a_0$, inside the classically allowed region, which imposed an artificial reflection phase on that path and thereby distorted the two-path interference that determines $|S_{01}|^2$. A convergence scan shows that $R_{\min}=2.2, 1.6, 1.4\,a_0$ are unconverged, while $R_{\min}=1.25, 1.15, 1.05\,a_0$ give identical rates (0.22 $k_L$ at 0.006 K, 0.68 $k_L$ at 2.5 K, 0.64 $k_L$ at 10 K); the outer boundary ($R_{\max}=300\to800\,a_0$) and step ($h=0.01\to0.0025\,a_0$) leave the rates unchanged to all printed digits. The homonuclear resonances were affected more weakly (ℓ = 7 rate peak 6.44 → 6.12 K; ℓ = 4 1.46 → 1.49 K; ℓ = 11 30.91 → 29.93 K), while the g channels, whose wavefunctions decay exponentially below $R\approx7.6\,a_0$, are unaffected. The previously reported overestimate of the rate at $E\ge1$ K (1.6–2.0 times the experimental value) disappeared with the converged grid.
2. **Exchange coupling model.** The earlier code used $V_{12}=\tfrac12\sqrt{\mathrm{gap}^2-\Delta^2}$ truncated to zero where the gap falls below $\Delta$ ($R\gtrsim9.4\,a_0$), which removed the coupling precisely in the Demkov transition window, and the switch-on radius of the isotope step was tied to a fitting parameter of the long-range tail. The exact exchange coupling $V_{12}=(V_u-V_g)/2$ and the $S_{\rm iso}\equiv1$ default replace both. A phase-difference reference curve used earlier was also shown to violate single-partial-wave unitarity (a peak of $16.4\times10^{-10}$ against the unitarity bound $9.3\times10^{-10}$ cm³ s⁻¹) and is retained only as a diagnostic.

The corrected rate coefficients are compared with experiment in Fig. 7b. Self-consistency checks include the identity $\int I_{\rm ce}(\theta)\,d\Omega=(\pi/k^2)\sum_l(2l+1)|S_{01}|^2$ (agreement to $10^{-5}$) and the agreement between the rate derived from the integral cross section and the directly computed one. The He₂⁺ suite comprises 19 tests (8 physics tests and 11 executable boundary checks) and passes on the cluster.

**Table 6.** He₂⁺ benchmark comparison. Reference values are the literature/experimental values quoted in the source study; "this work" is the converged CBS result unless noted.

| Quantity | Reference | This work | Deviation |
|---|---|---|---|
| $n_{\max}$ (ℓ=1) | 27 | 27.07 | +0.07 |
| $D_e(X\,^2\Sigma_u^+)$ | 28 710 K | 28 752.8 K | +0.14% |
| $D_e(A\,^2\Sigma_g^+)$ | ~25 K | 24.62 K | −1.5% |
| homonuclear ℓ=4 (g) resonance | 1.53±0.06 K | 1.49 K | −0.04 K |
| homonuclear ℓ=6 (g) | 3.2±0.1 K | 3.41 K | +0.21 K |
| homonuclear ℓ=7 (u) | 6.1±0.1 K | 6.12 K | +0.02 K |
| homonuclear ℓ=8 (g) | 16.6±0.2 K | 16.04 K | −0.56 K |
| homonuclear ℓ=11 (u) | 31.5±0.2 K | 27.91 K (pole), 29.93 K (rate peak) | −1.6 K (5.0%) |
| heteronuclear exothermic ℓ=2 | 90±11 mK | 82 mK | −8 mK |
| heteronuclear exothermic ℓ=5 | 2.5±0.1 K | 2.64 K | +0.14 K |
| heteronuclear exothermic ℓ=6 | 6.5±0.4 K | 7.10 K | +0.60 K |
| $\Delta E_{\rm iso}$ | 15.0±0.1 K | 15.0466 K | 0.000 K (ab initio) |
| $k_L/2$ | 4.04×10⁻¹⁰ cm³ s⁻¹ | 4.042×10⁻¹⁰ | +0.05% |
| de Broglie wavelength (6.1 K) | 0.9 nm | 0.886 nm | −1.5% |
| heteronuclear incident / outgoing λ (0.09 K) | 7.8 / 0.6 nm | 7.87 / 0.606 nm | +0.9% / +1.0% |

![Figure 6](figures/fig6_he2plus_pec_convergence.png)

**Figure 6.** Basis-set convergence of the He₂⁺ potential curves. (a) $X\,^2\Sigma_u^+$ potential from the dense CBS(3,4) base with high-X direct FCI points; (b) equilibrium well; (c) well depth against cardinal number (28468 → 28631 → 28679 → 28693 K vs literature 28 710 K); (d) $A\,^2\Sigma_g^+$ van der Waals well.

![Figure 7](figures/fig7a_he2plus_backward_rate.png)

![Figure 7 (continued)](figures/fig7b_he2plus_heteronuclear_rate.png)

**Figure 7.** Scattering results for He₂⁺. (a) Homonuclear backward-hemisphere rate coefficient on the X = 5 and CBS(3,4) potentials (the difference is below the line width), with the experimental resonance positions marked. (b) Heteronuclear $^4\mathrm{He}^+ + ^3\mathrm{He} \to ^3\mathrm{He}^+ + ^4\mathrm{He} + 15.0$ K rate coefficient from the corrected two-state coupled-channel model (solid; dotted: experimental-resolution convolution), compared with the digitised literature curves and experiment; the horizontal line is $k_L/2 = 4.04\times10^{-10}$ cm³ s⁻¹.

---

## 9. Discussion, limitations and lessons

**Scope.** The platform covers the chain from electronic structure to scattering observables for triatomic and few-atom systems, with explicit symmetry handling (identical nuclei, electronic angular momentum) and complex potentials for autoionizing entrance channels. It is designed for research workflows that must remain reproducible months later: every result is tied to a script, a configuration, and a validation job.

**Known limitations.** The following boundaries are documented in the code and must be respected in quantitative use:

- *Electronic structure.* The spin–orbit operator is one-electron Breit–Pauli (no two-electron screening), which overestimates light-element splittings (F 1.46×) and approaches experiment for heavier elements (Br 1.00×); an effective-Z option is available. EOM-CCSD root tracking is experimental and state identity can drift across crossings. The SMD implementation inherits the library's experimental status and is not claimed to be quantitatively accurate. The CASSCF driver cannot be combined with the selected-CI solver (explicit error). A first-principles CAP-CI treatment of autoionization widths was implemented and verified on bound states but cannot resolve the He\*+Li resonance with the present basis/active space; the widths used in §7 come from Feshbach $L^2$ pseudostates. (An early SCF study reported a 54 meV van der Waals well for a quartet curve; counterpoise correction showed it to be a basis-set-superposition artifact, leaving |V| < 1 meV — a reminder that uncorrected counterpoise errors are of the order of the whole binding energy in weakly bound systems.)
- *Machine-learned potentials.* The committee is bound to a fixed composition and atom number; all elements share a single atomic network; the angular symmetry-function form deviates from the original Behler–Parrinello form for $\zeta\ge2$ and uses a single angular width; descriptors are computed with direct loops ($N\lesssim20$); there is no message-passing or graph architecture, and training runs in pure NumPy on the CPU. The cutoff radius and Gaussian widths must be matched to the system; the defaults are for small molecules.
- *Dynamics.* The two-dimensional stationary solver is a prototype (no transverse kinetic coupling or flux normalisation) and is gated as experimental. Quasi-classical trajectories lack tunnelling and interference and suffer zero-point leakage. The wavepacket energy deconvolution is ill-posed and is reported with its condition number. The QCT and wavepacket modules assume two-dimensional Jacobi coordinates.

**Lessons from the verification programme.** The verification-first design was not cosmetic: the checks found genuine defects whose signatures were otherwise invisible in the final numbers. Among them: a negative-index wrap in the NEB tangent that collapsed the path (barrier wrong by an order of magnitude); a harmonic-frequency routine that discarded the imaginary mode by selecting the "largest" eigenvalues (a transition state reported as having zero imaginary frequencies); a mass-weighting inversion in the IRC that made the path diverge; a missing perturbative-triples term in the CCSD(T) gradient; an indexing defect in the determinant-Hamiltonian two-electron weights; two integral-layer defects in the spin–orbit module; an inner-boundary truncation inside the classically allowed region of a coupled-channel calculation (§8.3); and, in the machine-learning layer, a missing factor in the cutoff derivative and a missing chain-rule factor for standardised features, both exposed by comparing analytic forces against central differences. In each case the fix was accompanied by a regression test. The practical lesson is that checks must be *quantitative and independent* (analytic limits, finite differences, unitarity, sum rules, exact permutation tests) rather than internal consistency assertions.

---

## 10. Conclusions

We have described AutoQuantumDynamics, a verification-first platform that connects ab initio electronic structure, potential energy surfaces, permutation-invariant machine-learned potentials and quantum scattering observables within a single, reproducible code base. The electronic-structure layer exposes a broad method ladder behind one energy-and-gradient interface and has been validated against analytic limits, finite differences and literature benchmarks; the machine-learned layer provides exact permutation invariance, uncertainty quantification and analytic forces with verified accuracy; the dynamics layer spans one- and two-dimensional wavepackets, quasi-classical trajectories, thermal rates and multi-channel complex-optical-potential scattering with tensor coupling. Two end-to-end applications demonstrate the chain on systems with independent reference data: four-channel Penning ionization of He\* + Li from first-principles potentials and widths to cross sections obeying the Wigner threshold law with strong forward–backward asymmetries; and ultracold He₂⁺ ion–atom collisions with FCI/CBS potentials, Born–Oppenheimer-breakdown corrections, identical-boson interference and a corrected non-adiabatic coupling that reproduces the measured charge-exchange rate. The remaining limitations are documented in the code and summarised in §9; they define the roadmap rather than being hidden in the results.

---

## Data and code availability

The platform source code is publicly available at https://github.com/l1Ha/AutoQuantumDynamics (companion PES package: https://github.com/l1Ha/AutoQuantumPES). The machine-readable data package for this article — `metrics.json` (headline numerical results), `results.csv` (all tables in long format), structured data files for the two applications, `schema.json` (JSON Schema and data dictionary) and the archived validation records — is available at https://github.com/l1Ha/AutoQuantumDynamics-AI-Package, with direct raw links:

- metrics: https://raw.githubusercontent.com/l1Ha/AutoQuantumDynamics-AI-Package/main/metrics.json
- results table: https://raw.githubusercontent.com/l1Ha/AutoQuantumDynamics-AI-Package/main/results.csv
- schema / data dictionary: https://raw.githubusercontent.com/l1Ha/AutoQuantumDynamics-AI-Package/main/schema.json
- He\*+Li potentials and widths: https://raw.githubusercontent.com/l1Ha/AutoQuantumDynamics-AI-Package/main/data/heli_feshbach_4channels.json
- He\*+Li cross sections: https://raw.githubusercontent.com/l1Ha/AutoQuantumDynamics-AI-Package/main/data/heli_penning_dcs_ics.json
- He₂⁺ benchmark table: https://raw.githubusercontent.com/l1Ha/AutoQuantumDynamics-AI-Package/main/data/he2plus_benchmarks.json

Figures were generated from the archived data files; the script that renders Fig. 4 is included in the data package.

## Author contributions and AI disclosure

LI Hao defined the scientific scope, set the verification requirements, and reviewed all reported results. ZCode Research Agent (model: deepseek-flash) implemented the software changes, designed and ran the numerical verification jobs, assembled the figures, and drafted the manuscript. Every quantitative value in the tables and figures is generated from the archived data files and validation logs listed above.

## References

1. J. Behler and M. Parrinello, Generalized neural-network representation of high-dimensional potential-energy surfaces, *Phys. Rev. Lett.* **98**, 025901 (2007).
2. J. Behler, Four generations of high-dimensional neural network potentials, *Chem. Rev.* **121**, 10037 (2021).
3. A. P. Bartók, M. C. Payne, R. Kondor, and G. Csányi, Gaussian approximation potentials, *Phys. Rev. Lett.* **104**, 136403 (2010).
4. S. Batzner, A. Musaelian, L. Sun, M. Geiger, J. P. Mailoa, M. Kornbluth, N. Molinari, T. E. Smidt, and B. Kozinsky, *Nat. Commun.* **13**, 2453 (2022).
5. A. Musaelian, S. Batzner, A. Johansson, L. Sun, C. J. Owen, M. Kornbluth, and B. Kozinsky, *Nat. Commun.* **14**, 579 (2023).
6. D. P. Kingma and J. Ba, Adam: a method for stochastic optimization, *ICLR* (2015); arXiv:1412.6980.
7. Q. Sun, T. C. Berkelbach, N. S. Blunt, G. H. Booth, S. Guo, Z. Li, J. Liu, J. D. McClain, E. R. Sayfutyarova, S. Sharma, S. Wouters, and G. K.-L. Chan, Recent developments in the PySCF program package, *J. Chem. Phys.* **153**, 024109 (2020).
8. Q. Sun, X. Zhang, S. Banerjee, P. Bao, M. Barbry, N. S. Blunt, N. A. Bogdanov, G. H. Booth, J. Chen, Z.-H. Cui, J. J. Eriksen, Y. Gao, S. Guo, J. Hermann, M. R. Hermes, K. Koh, P. Krawczyk, M. Lee, Y. Liu, S. Lu, E. R. Sayfutyarova, M. Schenke, P. Schieber, J. E. S. van der Wal, and G. K.-L. Chan, *WIREs Comput. Mol. Sci.* **8**, e1340 (2018).
9. A. H. Larsen, J. J. Mortensen, J. Blomqvist, I. E. Castelli, R. Christensen, M. Dułak, J. Friis, M. N. Groves, B. Hammer, C. Hargus, E. D. Hermes, P. C. Jennings, P. B. Jensen, J. Kermode, J. R. Kitchin, E. L. Kolsbjerg, J. Kubal, K. Kaasbjerg, S. Lysgaard, J. B. Maronsson, T. Maxson, T. Olsen, L. Pastewka, A. Peterson, C. Rostgaard, J. Schiøtz, O. Schütt, M. Strange, K. S. Thygesen, T. Vegge, L. Vilhelmsen, M. Walter, Z. Zeng, and K. W. Jacobsen, The atomic simulation environment — a Python library for working with atoms, *J. Phys.: Condens. Matter* **29**, 273002 (2017).
10. C. R. Harris, K. J. Millman, S. J. van der Walt, et al., Array programming with NumPy, *Nature* **585**, 357 (2020).
11. P. Virtanen, R. Gommers, T. E. Oliphant, et al., SciPy 1.0: fundamental algorithms for scientific computing in Python, *Nat. Methods* **17**, 261 (2020).
12. E. P. Wigner, On the behavior of cross sections near thresholds, *Phys. Rev.* **73**, 1002 (1948).
13. P. E. Siska, Molecular-beam studies of Penning ionization, *Rev. Mod. Phys.* **65**, 337 (1993).
14. B. R. Johnson, New numerical method for non-linear second-order differential equations, *J. Chem. Phys.* **67**, 4086 (1977).
15. M. Movre, C. Thiel, and W. Meyer, *J. Chem. Phys.* **113**, 1484 (2000).
16. G. Racah, Theory of complex spectra II, *Phys. Rev.* **62**, 438 (1942).
17. R. N. Zare, *Angular Momentum: Understanding Spatial Aspects in Chemistry and Physics* (Wiley, New York, 1988).
18. B. R. Johnson, A generalized renormalized Numerov method, *J. Chem. Phys.* **69**, 4678 (1978).
19. R. Kosloff, Time-dependent quantum-mechanical methods for molecular dynamics, *J. Phys. Chem.* **92**, 2087 (1988).
20. M. D. Feit, J. A. Fleck Jr., and A. Steiger, Solution of the Schrödinger equation by a spectral method, *J. Comput. Phys.* **47**, 412 (1982).
21. G. Strang, On the construction and comparison of difference schemes, *SIAM J. Numer. Anal.* **5**, 506 (1968).
22. W. H. Press, S. A. Teukolsky, W. T. Vetterling, and B. P. Flannery, *Numerical Recipes: The Art of Scientific Computing*, 3rd ed. (Cambridge University Press, 2007).
23. K. T. Tang and J. P. Toennies, An improved simple model for the van der Waals potential based on universal damping functions for the dispersion coefficients, *J. Chem. Phys.* **80**, 3726 (1984).
24. R. Côté and A. Dalgarno, Ultracold atom–ion collisions, *Phys. Rev. A* **62**, 012709 (2000).
25. A. Das, M. Tomza, E. Narevicius, et al., Collision inside an atom: quantum ion–atom dynamics, arXiv:2610.18345 (2026).
26. N. F. Mott and H. S. W. Massey, *The Theory of Atomic Collisions*, 3rd ed. (Oxford University Press, 1965).
27. M. Born and K. Huang, *Dynamical Theory of Crystal Lattices* (Oxford University Press, 1954).
28. C. Angeli, R. Cimiraglia, S. Evangelisti, T. Leininger, and J.-P. Malrieu, Introduction of n-electron valence states for multireference perturbation theory, *J. Chem. Phys.* **114**, 10252 (2001).
29. E. R. Sayfutyarova, Q. Sun, G. K.-L. Chan, and G. Knizia, Automated construction of molecular active spaces from atomic valence orbitals, *J. Chem. Theory Comput.* **13**, 4063 (2017).
30. G. Henkelman, B. P. Uberuaga, and H. Jónsson, A climbing image nudged elastic band method for finding saddle points and minimum energy paths, *J. Chem. Phys.* **113**, 9901 (2000).
31. K. Fukui, The path of chemical reactions — the IRC approach, *Acc. Chem. Res.* **14**, 363 (1981).
32. D. Peng and M. Reiher, Local relativistic exact decoupling, *J. Chem. Phys.* **136**, 244108 (2012).
33. A. V. Marenich, C. J. Cramer, and D. G. Truhlar, Universal solvation model based on solute electron density and on a continuum model of the solvent defined by the bulk dielectric constant and atomic surface tensions, *J. Phys. Chem. B* **113**, 6378 (2009).
34. A. Klamt and G. Schüürmann, COSMO: a new approach to dielectric screening in solvents with explicit expressions for the screening energy and its gradient, *J. Chem. Soc., Perkin Trans. 2*, 799 (1993).
35. G. C. Schatz, Quantum scattering of nonreactive systems, *Rev. Mod. Phys.* **61**, 669 (1989).
36. T. Helgaker, W. Klopper, H. Koch, and J. Noga, Basis-set convergence of correlated calculations on water, *J. Chem. Phys.* **106**, 9639 (1997).
37. T. H. Dunning Jr., Gaussian basis sets for use in correlated molecular calculations. I. The atoms boron through neon and hydrogen, *J. Chem. Phys.* **90**, 1007 (1989).
38. R. A. Kendall, T. H. Dunning Jr., and R. J. Harrison, Electron affinities of the first-row atoms revisited. Systematic basis sets and wave functions, *J. Chem. Phys.* **96**, 6796 (1992).
39. F. Weigend and R. Ahlrichs, Balanced basis sets of split valence, triple zeta valence and quadruple zeta valence quality for H to Rn: design and assessment of accuracy, *Phys. Chem. Chem. Phys.* **7**, 3297 (2005).
40. T. Helgaker, P. Jørgensen, and J. Olsen, *Molecular Electronic-Structure Theory* (Wiley, 2000).
41. A. Berning, M. Schweizer, H.-J. Werner, P. J. Knowles, and P. Palmieri, Spin–orbit matrix elements for internally contracted multireference configuration interaction wavefunctions, *Mol. Phys.* **98**, 1823 (2000).
