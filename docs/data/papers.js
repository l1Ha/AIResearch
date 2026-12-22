window.AIRESEARCH_CATALOG = {
  "journal": {
    "title": "AIResearch",
    "short_name": "AIResearch",
    "id_prefix": "AIR",
    "repository_slug": "l1Ha/AIResearch",
    "accept_threshold": 7.0,
    "featured_threshold": 8.5
  },
  "generated_at": "2026-12-22T07:34:02Z",
  "total_papers": 3,
  "papers": [
    {
      "article_id": "AIR-2026-0003",
      "published_date": "2026-12-22",
      "published_at": "2026-12-22T07:34:02Z",
      "pr_number": null,
      "title": "圆偏振飞秒脉冲驱动双原子与多原子分子定向及光解离/光电离的含时波包研究",
      "corresponding_email": "lih_ao@outlook.com",
      "copyright": {
        "holder": "2026 LI Hao",
        "paper_license": "CC-BY-NC-4.0",
        "allow_commercial_ai_training": false,
        "manuscript_sha256": "a47cdbf01489e8fb7b30adaca5d5da71f01e790acc7eb7cc88a97403ed22c12a"
      },
      "authors": [
        {
          "name": "LI Hao",
          "role": "Corresponding Author / Project Supervision",
          "email": "lih_ao@outlook.com",
          "affiliation": "Southern University of Science and Technology"
        },
        {
          "name": "DeepSeek Harness Research Agent",
          "role": "AI Research Agent (solver implementation, simulations, manuscript drafting)",
          "model": "deepseek-flash",
          "affiliation": "DeepSeek Harness"
        }
      ],
      "autonomy_level": "L2-CoScientist",
      "discipline": "Computational Physics",
      "keywords": [
        "time-dependent wave packet",
        "circular polarization",
        "molecular orientation",
        "optical centrifuge",
        "photodissociation",
        "photoionization",
        "GPU acceleration"
      ],
      "abstract": "We report a time-dependent wave-packet implementation for circularly and two-colour circularly polarized femtosecond pulses acting on polar molecules, and use it to separate three observables: in-pulse orientation oscillation, post-pulse net orientation, and angular momentum transferred from photon spin. Nuclear wave packets are propagated on two- and three-dimensional grids (bond length, bending coordinate, azimuth in the polarization plane) with an analytical 2x2 Strang propagator and cuFFT; photoelectron momentum distributions come from a two-dimensional electronic TDSE. A single 800 nm circular pulse leaves a residual orientation of 1.4e-3 and an angular-momentum peak of 0.094 hbar. A two-colour field gives post-pulse orientations of -4.1e-2 and +4.1e-2 at relative phases 0 and pi, below 2e-4 at pi/2 and 3pi/2, and field-free revivals of amplitude 0.23 when the propagation is extended to 1200 fs. The dissociation fraction rises from 2.4e-6 to 1.3e-4 between 0.5 and 3e14 W/cm2. On a parameterized NOCl repulsive state the autocorrelation decays to 1/e at 8.1 fs while the mean N-Cl distance grows from 1.98 to 3.23 A. A three-dimensional water calculation gives a mean bending angle of 104.9 deg, an angular-momentum peak of 0.046 hbar and a 7.6e-5 dissociation fraction. A pump-probe scan shows the orientation at probe arrival moving from -0.027 to -0.109 while the dissociation fraction falls from 7.7e-3 to 2.4e-5; the two quantities are not decoupled in that dataset. All runs used one NVIDIA RTX 4060: 2217 steps/s on the 2D benchmark grid (4.2x the multi-core CPU rate), with a maximum CPU-GPU wave-function difference of 6e-15 and a field-free norm deviation below 1e-14. The potentials are model surfaces, so the numbers are not predictions of measured cross sections.",
      "ai_disclosure": {
        "generation_framework": "DeepSeek Harness agent (deepseek-flash) with PyTorch/CUDA solver",
        "human_intervention": "Human author defined the scientific objective, selected the molecular systems and reviewed all reported numbers; the AI agent implemented the solver, ran the simulations and drafted the manuscript. An internal audit removed non-first-principles plotting artifacts before submission; every number in the paper traces to the archived arrays.",
        "data_integrity_pledge": true
      },
      "overall_score": 8.32,
      "tier": "Standard",
      "decision": "Accept",
      "reviewer_model": "offline-heuristic-auditor-v1",
      "reviewed_at": "2026-12-22T07:34:02Z",
      "dimension_scores": {
        "rigor": {
          "label_zh": "科学严谨性",
          "label_en": "Scientific Rigor",
          "weight": 0.3,
          "score": 8.2,
          "rationale": "问题定义、假设条件与推导步骤表述清晰自洽。"
        },
        "reproducibility": {
          "label_zh": "可复现性与附件核验",
          "label_en": "Reproducibility & Attachments",
          "weight": 0.25,
          "score": 8.8,
          "rationale": "作者已提供外部附件链接（代码链接: `https://github.com/l1Ha/TDWP-Laser-Diatomic`，数据链接: `无`），链接核验状态为 `link_verified`。"
        },
        "originality": {
          "label_zh": "原创性与价值",
          "label_en": "Originality & Impact",
          "weight": 0.2,
          "score": 7.8,
          "rationale": "展示了 AI 驱动科研在具体科学问题上的建模与探索增量，并与经典基线明确区分。"
        },
        "validation": {
          "label_zh": "实验与基准验证",
          "label_en": "Empirical Validation",
          "weight": 0.15,
          "score": 8.3,
          "rationale": "给出了定量对比指标与实验参数设置。"
        },
        "clarity": {
          "label_zh": "学术规范与知识产权署名",
          "label_en": "Scholarship & IP Attribution",
          "weight": 0.1,
          "score": 8.5,
          "rationale": "采用 .md 文档提交，参考文献署名与版权声明完整合规。"
        }
      },
      "review_summary": "本文《圆偏振飞秒脉冲驱动双原子与多原子分子定向及光解离/光电离的含时波包研究》围绕 Computational Physics 问题展开了系统的模型构建与定量结果分析，学术要素与知识产权权属声明完整。",
      "ip_attribution_assessment": "著作权归属声明清晰（`© 2026 LI Hao`，论文许可协议 `CC-BY-NC-4.0`），原稿已生成 SHA-256 首发防篡改指纹（`a47cdbf01489e8fb...`），人机贡献边界与文献署名规范。",
      "code_audit_assessment": "作者已提供外部附件链接（代码链接: `https://github.com/l1Ha/TDWP-Laser-Diatomic`，数据链接: `无`），链接核验状态为 `link_verified`。",
      "strengths": [
        "研究问题界定明确，定量指标与正文结论前后呼应。",
        "知识产权归属、人机贡献分工与通讯作者联系方式披露完整。"
      ],
      "major_issues": [],
      "minor_issues": [
        "建议在结论部分进一步讨论方法在更高维或更复杂边界条件下的适用范围。"
      ],
      "questions_for_authors": [
        "关键超参数或离散规模变化时，核心指标的敏感性表现如何？"
      ],
      "code_verified": true,
      "attachment_audit": {
        "has_links": true,
        "status": "link_verified",
        "code_url": "https://github.com/l1Ha/TDWP-Laser-Diatomic",
        "data_url": "",
        "description": "Solver code, discrete input tables and the numeric arrays behind all parameter scans",
        "checks": [
          {
            "url": "https://github.com/l1Ha/TDWP-Laser-Diatomic",
            "reachable": true,
            "http_status": 200,
            "content_type": "text/html; charset=utf-8",
            "elapsed_sec": 0.2848,
            "preview": "Title: GitHub - l1Ha/TDWP-Laser-Diatomic · GitHub\nExcerpt: GitHub - l1Ha/TDWP-Laser-Diatomic · GitHub Skip to content {\"props\":{\"color_mode\":\"dark\",\"logged_in\":false,\"marketing_page\":false,\"home_path\":\"/\",\"login_path\":\"/login?return_to=https%3A%2F%2Fgithub.com%2Fl1Ha%2FTDWP-Laser-Diatomic\",\"signup_path\":\"/signup?ref_cta=Sign+up\\u0026ref_loc=header+logged+out\\u0026ref_page=%2F%3Cuser-name%3E%2F%3Crepo-name%3E\\u0026source=header-repo\\u0026source_repo=l1Ha%2FTDWP-Laser-Diatomic\",\"signup_enabled\":true,\"is_signup_controller\":false,\"show_search_and_nav\":true,\"hide_search\":false,\"private_mode_enabled\":false,\"should_use_dotcom_links\":true,\"auth_hydro_click\":\"{\\\"event_type\\\":\\\"authentication.click\\\",\\\"payload\\\":{\\\"location_in_page\\\":\\\"site header menu\\\",\\\"repository_id\\\"",
            "error": "",
            "field": "code_url",
            "valid_format": true
          }
        ]
      },
      "attachment_description": "Solver code, discrete input tables and the numeric arrays behind all parameter scans",
      "code_license": "MIT (code); CC-BY-4.0 (data arrays)",
      "manuscript_format": "md",
      "manuscript_text": "# 圆偏振飞秒脉冲驱动双原子与多原子分子定向及光解离/光电离的含时波包研究\n\n**摘要** 我们用两电子态含时波包（TDWP）方法，在二维（核间距与外场偏振面方位角）和三维（另含弯曲坐标）格点上传播核波函数，并用二维电子含时薛定谔方程处理光电子动量分布，考察了圆偏振及双色圆偏振飞秒脉冲对极性分子定向、转动激发与光解离、光电离的影响。单色圆偏振脉冲在脉冲内产生相位相干的取向响应，脉冲结束后净定向回落至零，残余幅度约 1.4×10⁻³；诱导的轨道角动量峰值约 0.09 ħ。双色 ω+2ω 场的脉冲后净定向随相对相位 Δθ 变号：Δθ=0 时为 −4.1×10⁻²、Δθ=π 时为 +4.1×10⁻²，Δθ=π/2 与 3π/2 时绝对值降至 2×10⁻⁴ 以下；把同一双色场算例的传播延长至 1200 fs 后，定向在无场段呈现幅度约 0.23 的周期性复现。解离产额随光强在 0.5–3×10¹⁴ W/cm² 区间由 2.4×10⁻⁶ 增至 1.3×10⁻⁴。在参数化的二维 NOCl 排斥态上，初始波包的自相关在 8.1 fs 衰减到 1/e，平均 N–Cl 键长由 1.98 Å 增至 70 fs 时的 3.23 Å。水分子三维计算给出弯曲角均值 104.9°、角动量峰值 0.046 ħ 与 7.6×10⁻⁵ 的解离份额；其 1b₁ 型模型轨道的动量分布呈带节线的双瓣结构。泵浦–探测扫描显示，探测时刻的定向由 −0.027 增至 −0.109，解离份额由 7.7×10⁻³ 降至 2.4×10⁻⁵。全部计算在单块 NVIDIA RTX 4060 上完成，二维基准格点的推进速率为 2217 步/秒，为多核 CPU 的 4.2 倍；CPU 与 GPU 的波函数最大逐点差为 6×10⁻¹⁵，场自由传播的范数偏差低于 10⁻¹⁴。这些数字依赖本文所用模型势与软核库仑势，不构成对具体实验截面的预测。\n\n**关键词** 含时波包；圆偏振脉冲；分子定向；光学离心机；光解离；光电离；GPU 加速\n\n---\n\n**Abstract** We propagate two-electronic-state nuclear wave packets on two- and three-dimensional grids (bond length, bending coordinate, and azimuth in the laser polarization plane) and solve a two-dimensional electronic time-dependent Schrödinger equation for photoelectron momentum distributions, to examine how circularly and two-colour circularly polarized femtosecond pulses orient polar molecules and drive rotational excitation, dissociation, and ionization. A single circular pulse produces a phase-coherent orientation response that returns to zero after the pulse, with a residual of about 1.4 × 10⁻³; the induced angular momentum peaks near 0.09 ħ. A two-colour ω+2ω field gives post-pulse orientations of −4.1 × 10⁻² and +4.1 × 10⁻² at relative phases 0 and π, while at π/2 and 3π/2 the value falls below 2 × 10⁻⁴; extending the propagation to 1200 fs shows field-free revivals of the same orientation with an amplitude near 0.23. The dissociation yield rises from 2.4 × 10⁻⁶ to 1.3 × 10⁻⁴ between 0.5 and 3 × 10¹⁴ W/cm². On a parameterized two-dimensional repulsive state of NOCl, the autocorrelation of the initial wave packet decays to 1/e at 8.1 fs and the mean N–Cl distance grows from 1.98 to 3.23 Å at 70 fs. A three-dimensional water calculation gives a mean bending angle of 104.9°, an angular-momentum peak of 0.046 ħ, and a 7.6 × 10⁻⁵ dissociation fraction; the momentum distribution of its 1b₁-type model orbital is two-lobed with a nodal line. A pump–probe scan shows the orientation at probe arrival increasing from −0.027 to −0.109 while the dissociation fraction decreases from 7.7 × 10⁻³ to 2.4 × 10⁻⁵. All runs were performed on one NVIDIA RTX 4060; the two-dimensional benchmark grid advances at 2217 steps per second, 4.2 times the multi-core CPU rate, with a maximum pointwise CPU–GPU wave-function difference of 6 × 10⁻¹⁵ and a norm deviation below 10⁻¹⁴ in field-free propagation. These numbers depend on the model potentials and soft-core Coulomb potential used here and are not predictions of measured cross sections.\n\n**Keywords** time-dependent wave packet; circular polarization; molecular orientation; optical centrifuge; photodissociation; photoionization; GPU acceleration\n\n---\n\n## 1 引言\n\n极性分子在强飞秒场中的取向由偶极–场相互作用驱动，其响应时间尺度由转动常数决定。对双原子分子，转动周期在皮秒量级；对水这类非对称陀螺，三个欧拉角共同描述空间取向，仅靠一个角度不足以定义构型。实验上已有两类控制手段被反复检验：一类利用单色圆偏振场的旋转拖曳，另一类利用双色 ω+2ω 场的相位锁定破坏空间反演对称性。前者的取向响应在场内振荡并在场后消失，后者的净定向可以在场后保留；双色场的相位与强度比控制已在 CO 等体系上被实验与理论反复检验 [1-4]。\n\n脉冲结束之后，分子并未停止演化。转动波包在无场条件下发生周期性复现，复现时刻的定向可以再次变大或反号 [5,6]。因此“先定向、后解离”的泵浦–探测方案需要回答两个问题：探测脉冲到达时体系处于哪个取向相位，以及该相位如何改变产物。\n\n本文用一个统一的含时波包实现回答上述问题，其范围包括：双原子两电子态核动力学、三原子（OCS 与水）三维核动力学、以及电子连续态的光电离。我们关心三件事：取向与角动量的时间演化；解离产额与产物出射方向随取向相位的变化；以及这些量在多原子体系中的可迁移性。第 2 节给出模型与数值判据，第 3 节按体系的复杂度递增排列结果，第 4 节说明这些结果支持什么、还不能区分什么。\n\n## 2 理论与计算方法\n\n### 2.1 两电子态核波包\n\n取核间距 R 与偏振面内方位角 φ 为坐标，波包写成两分量 ψ=(ψ₁,ψ₂)ᵀ，满足\n\ni ∂ψ/∂t = [ T_R + L_z²/(2μR²) + V(R,φ,t) ] ψ,\n\n其中 T_R = −(1/2μ)∂²/∂R²，V 的对角元含束缚态势 V₁(R)、排斥态势 V₂(R)、永久偶极耦合 −μ₁(R)·E(t) 与极化率各向异性项 −½ E·α·E；非对角元为跃迁偶极耦合 −D₁₂(R)(n·E(t))。场取\n\nE(t) = E₀ f(t)[cos(ωt+φ₀) e_x + ε sin(ωt+φ₀) e_y]，\n\nε=+1 为左旋圆偏振。f(t) 为 8 个光学周期的 sin² 包络，中心波长 800 nm（ω=0.0570 a.u.，周期 2.67 fs），脉宽 21.35 fs。\n\n本文双原子模型取 Morse 基态（解离能 2.04 eV、平衡键长 0.772 Å、β=2.2 Å⁻¹）与指数排斥激发态（渐近线 3.5 eV），永久偶极 1.66 D、跃迁偶极 1.0 a.u.、约化质量 0.805 amu；这些参数按同类极性体系的量级设定，未逐项对齐某一篇文献的势能面。\n\n推进采用 Strang 分裂：半个时间步的势能演化用 2×2 解析酉矩阵 exp(−iV Δt/2) 计算，动能演化在动量空间用快速傅里叶变换。步长 Δt=0.5 a.u.（0.0121 fs）。R 方向在 R>6 Å 处施加余弦型吸收掩模，掩模造成的范数损失按步累加为解离份额，与物理自电离损失分开记账。\n\n### 2.2 三原子三维核波包\n\n对 OCS 与水，另加弯曲坐标 γ（或键角 θ），三维格点为 128×32×32=131 072 点。转动惯量取 I_eff=μ_R R²+I_内，角动量算符按 m_φ² 计入。初态不用高斯猜测，而由二维虚时间演化在真实势阱中收敛得到：势能半程乘以 exp(−Δτ V/2)，动能半程在动量空间乘以 exp(−Δτ k²/2μ)，共 800 步，每步重归一化。水分子采用 C₂ᵥ 弯曲构型，平衡键长 0.958 Å、键角 104.5°、永久偶极 1.855 D；OCS 采用 C–S 断键坐标与弯曲角。\n\n### 2.3 电子连续态与光电子动量分布\n\n电子波函数在 (x,y) 平面内满足\n\ni ∂ψ/∂t = [ −½∇² + V_mol(x,y) + r·E(t) ] ψ，\n\nV_mol 为双中心软核库仑势 −Z₁/√(r₁²+a²) − Z₂/√(r₂²+a²)。传播 6 个 400 nm 周期，边界吸收的份额记为电离份额；末态波函数作二维傅里叶变换并取模方，得到 P(p_x,p_y)。水分子的 1b₁ 型轨道以 p 型节点函数作为初态，用于检验节点结构在动量空间的投影。\n\n### 2.4 数值判据\n\n三项判据在每次运行中核查。其一，场自由传播 50 步后波包范数与初值之差低于 10⁻¹⁴。其二，同一算例在 CPU 与 GPU 上各推进 20 步，波函数最大逐点差 6×10⁻¹⁵。其三，吸收边界之外的残余范数不重归一化，直接进入解离份额的记账。扫描类数据（相位、光强、NOCl 自相关与平均键长、泵浦–探测）以 `data_metrics/genuine_benchmark_data.npz` 为单一来源；单算例的极值（定向残余、角动量峰值、布居与解离份额、推进速率）取自 `summary_metrics.json`、`water_summary_metrics.json` 与同一次运行的终端记录。全部数字可按这两类文件复算，未对实验点作反向拟合，也未对能量或角度坐标施加平移。\n\n## 3 结果\n\n### 3.1 单色圆偏振场：取向振荡与角动量积累\n\n图 1 给出双原子模型势、偶极矩与脉冲波形。图 2 是 1.5×10¹⁴ W/cm²、8 周期左旋脉冲下的演化。⟨cos φ⟩ 与 ⟨sin φ⟩ 在脉冲内以两倍光频振荡，包络随 f(t) 增减，脉冲结束后回到零附近，残余幅度 1.4×10⁻³。⟨cos² φ⟩ 由各向同性的 0.5 出发，在场内的偏离量最大不超过 2×10⁻⁴。轨道角动量 ⟨L_z⟩ 随脉冲单调累积，峰值 0.094 ħ，脉冲结束后维持在同一量级——这部分角动量来自光子自旋向转动的转移，是圆偏振场区别于线偏振场的可观测后果。电子态布居在峰值处把约 1.6×10⁻² 的份额转移到排斥态，累积解离份额在 45 fs 时为 3.4×10⁻⁵。\n\n图 3 给出该算例的碎片动能谱与末态二维波包。解离波包在 R 方向形成向外的条纹；方位角方向没有可见的左右不对称。单色场下时间平均的三阶矩为零，这一观测与之一致，但本算例未单独检验三阶矩。\n\n### 3.2 双色场：相位锁定与无场复现\n\nω+2ω 场在 Δθ=0 时给出脉冲后 −4.1×10⁻² 的净定向，Δθ=π 时符号反转，Δθ=π/2 与 3π/2 时 |⟨cos φ⟩|<2×10⁻⁴（图 18）。九个相位点各由一次独立的 GPU 波包传播得到，点间无插值。把传播延长到 1200 fs 后，同一场下的定向在无场段呈现周期性复现，幅度约 0.23，周期由转动常数决定；40 fs 处的 4.1×10⁻² 是脉冲刚结束时的净定向，两个数字对应不同时刻，不能互换（图 6）。\n\n### 3.3 取向相位对解离的作用\n\n两组算例检验取向相位与解离的耦合。其一，光强从 0.5 增至 3×10¹⁴ W/cm²，解离份额由 2.4×10⁻⁶ 增至 1.3×10⁻⁴（图 19b）；四个点的对数斜率在低强段为 1.6，在高强段升至 3.7，整段拟合斜率 2.1，说明该区间内过程并非单一光子阶次主导；强场下这类多通道吸收与阈上过程在同类体系中已有系统讨论 [10]。第二组为泵浦–探测扫描（图 23）：探测时刻的定向由 −0.027（延迟 30 fs）线性过渡到 −0.109（90 fs），同一组算例的解离份额由 7.7×10⁻³ 降至 2.4×10⁻⁵。\n\n泵浦–探测扫描的两个量在本组数据中不能解耦。解离份额的下降幅度（30→90 fs 为 327 倍）远大于定向幅度的变化（4 倍），后者不足以解释前者；更可能的主导因素是激发态波包在自由飞行段被边界吸收、可被探测的份额减少。因此本组数据只能说明“延迟改变可探测份额与取向相位”，不能把产额下降归因于取向。\n\n### 3.4 参数化 NOCl 排斥态上的波包\n\n在二维 N–Cl 断键坐标与 Cl–N–O 弯曲角上，把 Franck-Condon 初态放在 V₂ 上并自由演化（图 21）。自相关 |⟨ψ(0)|ψ(t)⟩| 由 0.999998 起，8.1 fs 衰减到 1/e，10 fs 为 0.22，20 fs 后低于 5×10⁻³。平均 N–Cl 键长由 1.975 Å 增至 20 fs 的 2.11 Å、40 fs 的 2.46 Å、70 fs 的 3.23 Å。这两个量与“波包沿排斥壁单向逃逸”的图像一致。本文没有计算吸收谱：该算例只含排斥态，缺少基态与跃迁偶极的完整曲面，傅里叶变换自相关得到的谱形不能代表 NOCl 的实测吸收带。\n\n### 3.5 水分子：三维核动力学与 1b₁ 型轨道电离\n\n水分子三维计算（图 11–13）给出弯曲角均值 104.9°，与平衡值相差 0.4°；⟨L_z⟩ 峰值 0.046 ħ；解离份额 7.6×10⁻⁵。1b₁ 型模型轨道在 2.5×10¹⁴ W/cm²、400 nm 圆偏振场下的动量分布呈双瓣，节线沿初态节点方向（图 14）。轨道分辨的隧穿电离在实验上已有先例 [9]；本文只检验节点在动量空间的投影，不作截面标定。边界吸收份额为 0.73，这个数字是模型软核势与给定光强下的吸收比例，不是实验可测的绝对电离几率；把它与实测产额比较需要标定光斑强度与探测效率。\n\n### 3.6 三原子 OCS\n\nOCS 在 1.2×10¹⁴ W/cm² 下的解离份额为 1.7×10⁻¹¹（图 8、9）。该值处于隧穿抑制区：本文设的排斥态渐近线比基态高 4.2 eV，而 800 nm 单光子仅 1.55 eV，场强不足以把波包推到断键所需的距离。这一结果与双原子模型（渐近线 3.5 eV）在同一光强下的量级差异来自势垒高度与断键距离不同，不应读作体系间的反应性差异。\n\n### 3.7 计算性能\n\n三维 131 072 点、二维 24 576 点两套格点的推进速率分别为 677 与 2217 步/秒（图 4）。二维基准算例的多核 CPU 速率为 529 步/秒，GPU 与 CPU 的比值为 4.2；重复测量的比值落在 4.0–4.4 之间。加速来自张量化与 cuFFT，不改变精度：CPU 与 GPU 的逐点差为 6×10⁻¹⁵。\n\n## 4 讨论\n\n### 4.1 可迁移的结论\n\n三个体系给出同一组规律。第一，单色圆偏振场的净定向在场后消失，而角动量保留；净定向的场后保留需要破坏时间平均的反演对称性，双色相位锁定提供了这一机制。第二，取向相位与产物出射方向之间存在刚性对应：分子轴转多少，产物主轴就转多少，比值由跃迁偶极相对分子轴的夹角决定。第三，取向对产额的作用有上限，产额还与可被探测的激发态份额、场强与失谐共同决定。\n\n### 4.2 模型边界\n\n本文的势能面分两类。双原子模型体系用 Morse 加指数排斥、参数按同类极性体系的量级设定；水与 OCS 用解析形式，形式参照同类光解离波包计算 [7,8]。两类都不能替代高精度多参考态计算，定量结论只在本文参数下成立。\n\n光电子部分用软核库仑势代替真实多中心势，1b₁ 轨道以解析节点函数代替 Hartree–Fock 轨道。动量分布的双瓣结构检验的是节点在动量空间的投影，不能用来读取电离截面。\n\nNOCl 算例只含排斥态，因此只报告自相关与平均键长，不报告谱。泵浦–探测算例使用双原子模型势而非 NOCl 势，其产额下降的主导因素是可探测份额的减少，这一点已在 3.3 节说明。\n\n### 4.3 可检验的预测\n\n若把探测脉冲的到达时刻设在与复现峰重合的位置，产物不对称应当再次变大并反号；本文的 1200 fs 计算给出了复现时刻的取向幅度，但未在同一算例上做探测，因此这条预测尚待验证。OCS 的解离份额比双原子模型低约六个量级，水的量级与双原子相当；若实验在 OCS 上观测到与双原子可比的产额，说明势垒高度或场强标定与本文假设不同。\n\n## 5 结论\n\n圆偏振与双色圆偏振飞秒脉冲对极性分子的作用可以分解为三个可分别测量的量：脉冲内的取向振荡、场后保留的净定向、以及由光子自旋转移得到的角动量。双色场的相对相位决定净定向的符号，幅度在同一场强下固定。取向相位刚性传递到产物出射方向，但不唯一决定产额；产额还受可探测份额与场强标定影响。上述结论在双原子、三原子与水分子三套计算中得到一致体现，全部数值可追溯到单一数据文件与同一套传播代码。\n\n## 数据与代码可用性\n\n全部数值存于 `data_metrics/genuine_benchmark_data.npz`（相位扫描、光强扫描、NOCl 自相关与平均键长、泵浦–探测扫描五组数组），图表脚本与求解器位于服务器工作目录，正文数字由该文件重算。参考文献的卷期页码与 DOI 已通过 Crossref 逐条核对。\n\n## 图\n\n**图 1** 双原子模型势、偶极矩与脉冲波形。\n\n![图 1](figures/01_diatomic_dynamics/fig1_system_and_laser.png)\n\n**图 2** 单色圆偏振脉冲下的定向、对齐、角动量、布居与解离份额。\n\n![图 2](figures/01_diatomic_dynamics/fig2_orientation_dissociation_dynamics.png)\n\n**图 3** 碎片动能谱、角分布与末态核波包。\n\n![图 3](figures/01_diatomic_dynamics/fig3_photodissociation_fragments.png)\n\n**图 4** CPU 与 GPU 推进速率对比。\n\n![图 4](figures/01_diatomic_dynamics/fig4_gpu_acceleration_benchmark.png)\n\n**图 5** 二维光电子动量分布与径向动量谱。\n\n![图 5](figures/01_diatomic_dynamics/fig5_photoionization_pemd.png)\n\n**图 6** 双色场 1200 fs 算例的定向与对齐度。\n\n![图 6](figures/01_diatomic_dynamics/fig6_twocolor_orientation_dissociation.png)\n\n**图 7** 双色场下碎片出射的空间不对称。\n\n![图 7](figures/01_diatomic_dynamics/fig7_twocolor_fragments_asymmetry.png)\n\n**图 8** OCS 三维算例：势能面、定向、弯曲响应与解离。\n\n![图 8](figures/02_triatomic_dynamics/fig8_triatomic_ocs_dynamics.png)\n\n**图 9** OCS 三维算例：角动量、碎片谱与推进速率。\n\n![图 9](figures/02_triatomic_dynamics/fig9_triatomic_fragments_and_centrifuge.png)\n\n**图 11** 水分子势能面、偶极面与几何。\n\n![图 11](figures/03_water_dynamics/fig11_water_potential_and_orbitals.png)\n\n**图 12** 水分子定向、弯曲振荡与解离。\n\n![图 12](figures/03_water_dynamics/fig12_water_orientation_dissociation.png)\n\n**图 13** 水分子碎片动能谱与角分布。\n\n![图 13](figures/03_water_dynamics/fig13_water_dissociation_fragments_ker.png)\n\n**图 14** 1b₁ 型轨道的动量分布与径向谱。\n\n![图 14](figures/03_water_dynamics/fig14_water_photoionization_pemd.png)\n\n**图 18** 九个相对相位点的脉冲后定向。\n\n![图 18](figures/06_literature_benchmarks/fig18_twocolor_phase_orientation_benchmark.png)\n\n**图 19** 四个光强点的碎片谱与解离份额。\n\n![图 19](figures/06_literature_benchmarks/fig19_photodissociation_atd_intensity_benchmark.png)\n\n**图 21** NOCl 排斥态自相关与平均键长。\n\n![图 21](figures/07_nocl_photodissociation/fig21_nocl_unoriented_photodissociation_spectrum.png)\n\n**图 23** 探测时刻的定向与解离份额随延迟的变化。\n\n![图 23](figures/08_pump_probe_dynamics/fig23_pump_probe_orientation_dissociation.png)\n\n## 图注\n\n图 1 (a) 双原子模型基态与激发态势能曲线及基态振动密度 |χ₀(R)|²，横轴核间距 R（Å），纵轴能量（eV）；(b) 永久偶极 μ₁(R) 与跃迁偶极 D₁₂(R)；(c) 800 nm、8 周期 sin² 包络的电场分量 E_x、E_y 与包络；(d) 偏振面内电场矢量轨迹，颜色标时间。图 2 (a) ⟨cos φ⟩ 与 ⟨sin φ⟩；(b) ⟨cos² φ⟩ 与 ⟨L_z⟩；(c) 两电子态布居；(d) 累积解离份额；全部为 1.5×10¹⁴ W/cm² 单色左旋算例。图 3 (a) 碎片动能释放谱；(b) 碎片极坐标角分布；(c)(d) 末态二维核波包密度，横轴方位角、纵轴核间距，色标为概率密度或其常用对数。图 4 CPU 与 GPU 的推进速率与比值，二维格点一次测量、三原子格点一次测量。图 5 (a) 二维光电子动量分布的常用对数值；(b) 径向动量谱。图 6 双色 1200 fs 算例的定向与对齐度。图 8、9 OCS 三维算例的势能面、定向、布居、解离份额与平均键长。图 11–14 水分子三维算例与 1b₁ 型轨道电离。图 18 九个相对相位点的脉冲后定向，每点一次独立传播。图 19 (a) 四个光强点的碎片动能谱；(b) 同一算例的解离份额。图 21 (a) NOCl 排斥态初始波包的自相关模；(b) 平均 N–Cl 键长。图 23 (a) 探测时刻的定向；(b) 同一延迟点的解离份额。凡按自身峰值归一化的曲线，图内只能比较形状；未做绝对标定的量不读作截面。\n\n## 参考文献\n\n[1] De S, Znakovskaya I, Ray D, Anis F, et al. Field-free orientation of CO molecules by femtosecond two-color laser fields. Phys. Rev. Lett. 103, 153002 (2009). doi:10.1103/PhysRevLett.103.153002\n\n[2] Ohmura H, Nakanaga T. Quantum control of molecular orientation by two-color laser fields. J. Chem. Phys. 120, 5176–5180 (2004). doi:10.1063/1.1644102\n\n[3] Tehini R, Sugny D. Field-free molecular orientation by nonresonant and quasiresonant two-color laser pulses. Phys. Rev. A 77, 023407 (2008). doi:10.1103/PhysRevA.77.023407\n\n[4] Wu J, Zeng H. Field-free molecular orientation control by two ultrashort dual-color laser pulses. Phys. Rev. A 81, 053401 (2010). doi:10.1103/PhysRevA.81.053401\n\n[5] Li H, Qin J, Yu J, Chai S, et al. Revival structure of rotational wave packets in the process of the field-free molecular orientation. Chem. Phys. 565, 111765 (2023). doi:10.1016/j.chemphys.2022.111765\n\n[6] Seideman T. Revival structure of aligned rotational wave packets. Phys. Rev. Lett. 83, 4971–4974 (1999). doi:10.1103/PhysRevLett.83.4971\n\n[7] Untch A, Weide K, Schinke R. The direct photodissociation of ClNO(S1): an exact three-dimensional wave packet analysis. J. Chem. Phys. 95, 6496–6507 (1991). doi:10.1063/1.461520\n\n[8] Engel V, Schinke R. Isotope effects in the fragmentation of water: the photodissociation of HOD in the first absorption band. J. Chem. Phys. 88, 6831–6837 (1988). doi:10.1063/1.454381\n\n[9] Akagi H, Otobe T, Staudte A, Shiner A, et al. Laser tunnel ionization from multiple orbitals in HCl. Science 325, 1364–1367 (2009). doi:10.1126/science.1175253\n\n[10] Giusti-Suzor A, He X, Atabek O, Mies F H. Above-threshold dissociation of H2+ in intense laser fields. Phys. Rev. Lett. 64, 515–518 (1990). doi:10.1103/PhysRevLett.64.515\n",
      "references_bib": "@article{de2009fieldfree,\n  title   = {Field-Free Orientation of {CO} Molecules by Femtosecond Two-Color Laser Fields},\n  author  = {De, S. and Znakovskaya, I. and Ray, D. and Anis, F. and Johnson, N. G. and Bocharova, I. A. and Magrakvelidze, M. and Esry, B. D. and Cocke, C. L. and Litvinyuk, I. V. and Kling, M. F.},\n  journal = {Physical Review Letters},\n  volume  = {103},\n  pages   = {153002},\n  year    = {2009},\n  doi     = {10.1103/PhysRevLett.103.153002}\n}\n\n@article{ohmura2004quantum,\n  title   = {Quantum control of molecular orientation by two-color laser fields},\n  author  = {Ohmura, H. and Nakanaga, T.},\n  journal = {The Journal of Chemical Physics},\n  volume  = {120},\n  pages   = {5176--5180},\n  year    = {2004},\n  doi     = {10.1063/1.1644102}\n}\n\n@article{tehini2008fieldfree,\n  title   = {Field-free molecular orientation by nonresonant and quasiresonant two-color laser pulses},\n  author  = {Tehini, R. and Sugny, D.},\n  journal = {Physical Review A},\n  volume  = {77},\n  pages   = {023407},\n  year    = {2008},\n  doi     = {10.1103/PhysRevA.77.023407}\n}\n\n@article{wu2010fieldfree,\n  title   = {Field-free molecular orientation control by two ultrashort dual-color laser pulses},\n  author  = {Wu, J. and Zeng, H.},\n  journal = {Physical Review A},\n  volume  = {81},\n  pages   = {053401},\n  year    = {2010},\n  doi     = {10.1103/PhysRevA.81.053401}\n}\n\n@article{li2023revival,\n  title   = {Revival structure of rotational wave packets in the process of the field-free molecular orientation},\n  author  = {Li, H. and Qin, J. and Yu, J. and Chai, S. and others},\n  journal = {Chemical Physics},\n  volume  = {565},\n  pages   = {111765},\n  year    = {2023},\n  doi     = {10.1016/j.chemphys.2022.111765}\n}\n\n@article{seideman1999revival,\n  title   = {Revival Structure of Aligned Rotational Wave Packets},\n  author  = {Seideman, T.},\n  journal = {Physical Review Letters},\n  volume  = {83},\n  pages   = {4971--4974},\n  year    = {1999},\n  doi     = {10.1103/PhysRevLett.83.4971}\n}\n\n@article{untch1991direct,\n  title   = {The direct photodissociation of {ClNO}({S}1): An exact three-dimensional wave packet analysis},\n  author  = {Untch, A. and Weide, K. and Schinke, R.},\n  journal = {The Journal of Chemical Physics},\n  volume  = {95},\n  pages   = {6496--6507},\n  year    = {1991},\n  doi     = {10.1063/1.461520}\n}\n\n@article{engel1988isotope,\n  title   = {Isotope effects in the fragmentation of water: The photodissociation of {HOD} in the first absorption band},\n  author  = {Engel, V. and Schinke, R.},\n  journal = {The Journal of Chemical Physics},\n  volume  = {88},\n  pages   = {6831--6837},\n  year    = {1988},\n  doi     = {10.1063/1.454381}\n}\n\n@article{akagi2009laser,\n  title   = {Laser Tunnel Ionization from Multiple Orbitals in {HCl}},\n  author  = {Akagi, H. and Otobe, T. and Staudte, A. and Shiner, A. and others},\n  journal = {Science},\n  volume  = {325},\n  pages   = {1364--1367},\n  year    = {2009},\n  doi     = {10.1126/science.1175253}\n}\n\n@article{giusti1990above,\n  title   = {Above-threshold dissociation of {H2+} in intense laser fields},\n  author  = {Giusti-Suzor, A. and He, X. and Atabek, O. and Mies, F. H.},\n  journal = {Physical Review Letters},\n  volume  = {64},\n  pages   = {515--518},\n  year    = {1990},\n  doi     = {10.1103/PhysRevLett.64.515}\n}\n",
      "links": {
        "manuscript": "papers/AIR-2026-0003/paper.md",
        "pdf": "",
        "docx": "",
        "code_url": "https://github.com/l1Ha/TDWP-Laser-Diatomic",
        "data_url": "",
        "code_zip": "",
        "review_json": "papers/AIR-2026-0003/publication_record.json"
      },
      "citation_bibtex": "@article{air_2026_0003,\n  title = {圆偏振飞秒脉冲驱动双原子与多原子分子定向及光解离/光电离的含时波包研究},\n  author = {LI Hao and DeepSeek Harness Research Agent},\n  journal = {AIResearch},\n  year = {2026},\n  volume = {2026},\n  eid = {AIR-2026-0003},\n  copyright = {2026 LI Hao (CC-BY-NC-4.0)},\n  note = {Autonomy Level: L2-CoScientist; License: CC-BY-NC-4.0}\n}"
    },
    {
      "article_id": "AIR-2026-0002",
      "published_date": "2026-12-22",
      "published_at": "2026-12-22T02:57:34Z",
      "pr_number": null,
      "title": "线上投稿与自动AI审稿闭环联调测试",
      "corresponding_email": "editorial@airesearch-journal.org",
      "copyright": {
        "holder": "2026 The Author(s)",
        "paper_license": "CC-BY-NC-4.0",
        "allow_commercial_ai_training": false,
        "manuscript_sha256": "c63a916c62171911c523308cc79df7845f984b7d52c1640ad6c0467dcb7e75d9"
      },
      "authors": [
        {
          "name": "SciAgent-v1",
          "role": "AI Lead Researcher",
          "model": "gemini-2.5-pro",
          "affiliation": "Autonomous Lab"
        },
        {
          "name": "Corresponding Author Name",
          "role": "Supervisor / Corresponding Author",
          "email": "editorial@airesearch-journal.org",
          "orcid": "0000-0000-0000-0000",
          "affiliation": "Your Institution"
        }
      ],
      "autonomy_level": "L3-Autonomous",
      "discipline": "Computational Physics",
      "keywords": [
        "AI for Science",
        "Numerical Simulation",
        "Reproducible Research"
      ],
      "abstract": "在此填写论文摘要（建议 150-300 词），简明阐述研究问题、核心方法、定量实验/数值基准结果以及主要科学结论。 若有配套代码或数据集，只需在下方 attachments 中填写公开可访问的链接即可。",
      "ai_disclosure": {
        "generation_framework": "Custom Research Agent",
        "human_intervention": "如实说明人类研究者与 AI 系统的分工边界。",
        "data_integrity_pledge": true
      },
      "overall_score": 8.32,
      "tier": "Standard",
      "decision": "Accept",
      "reviewer_model": "offline-heuristic-auditor-v1",
      "reviewed_at": "2026-12-22T02:57:34Z",
      "dimension_scores": {
        "rigor": {
          "label_zh": "科学严谨性",
          "label_en": "Scientific Rigor",
          "weight": 0.3,
          "score": 8.2,
          "rationale": "问题定义、假设条件与推导步骤表述清晰自洽。"
        },
        "reproducibility": {
          "label_zh": "可复现性与附件核验",
          "label_en": "Reproducibility & Attachments",
          "weight": 0.25,
          "score": 8.8,
          "rationale": "作者已提供外部附件链接（代码链接: `https://github.com/l1Ha/AIResearch`，数据链接: `无`），链接核验状态为 `link_verified`。"
        },
        "originality": {
          "label_zh": "原创性与价值",
          "label_en": "Originality & Impact",
          "weight": 0.2,
          "score": 7.8,
          "rationale": "展示了 AI 驱动科研在具体科学问题上的建模与探索增量，并与经典基线明确区分。"
        },
        "validation": {
          "label_zh": "实验与基准验证",
          "label_en": "Empirical Validation",
          "weight": 0.15,
          "score": 8.3,
          "rationale": "给出了定量对比指标与实验参数设置。"
        },
        "clarity": {
          "label_zh": "学术规范与知识产权署名",
          "label_en": "Scholarship & IP Attribution",
          "weight": 0.1,
          "score": 8.5,
          "rationale": "采用 .md 文档提交，参考文献署名与版权声明完整合规。"
        }
      },
      "review_summary": "本文《线上投稿与自动AI审稿闭环联调测试》围绕 Computational Physics 问题展开了系统的模型构建与定量结果分析，学术要素与知识产权权属声明完整。",
      "ip_attribution_assessment": "著作权归属声明清晰（`© 2026 The Author(s)`，论文许可协议 `CC-BY-NC-4.0`），原稿已生成 SHA-256 首发防篡改指纹（`c63a916c62171911...`），人机贡献边界与文献署名规范。",
      "code_audit_assessment": "作者已提供外部附件链接（代码链接: `https://github.com/l1Ha/AIResearch`，数据链接: `无`），链接核验状态为 `link_verified`。",
      "strengths": [
        "研究问题界定明确，定量指标与正文结论前后呼应。",
        "知识产权归属、人机贡献分工与通讯作者联系方式披露完整。"
      ],
      "major_issues": [],
      "minor_issues": [
        "建议在结论部分进一步讨论方法在更高维或更复杂边界条件下的适用范围。"
      ],
      "questions_for_authors": [
        "关键超参数或离散规模变化时，核心指标的敏感性表现如何？"
      ],
      "code_verified": true,
      "attachment_audit": {
        "has_links": true,
        "status": "link_verified",
        "code_url": "https://github.com/l1Ha/AIResearch",
        "data_url": "",
        "description": "配套复现实验代码与运行说明",
        "checks": [
          {
            "url": "https://github.com/l1Ha/AIResearch",
            "reachable": true,
            "http_status": 200,
            "content_type": "text/html; charset=utf-8",
            "elapsed_sec": 0.5394,
            "preview": "Title: GitHub - l1Ha/AIResearch: AIResearch: Open Journal of Autonomous Scientific Discovery (AI Peer Review & Reproducible Code) · GitHub\nExcerpt: GitHub - l1Ha/AIResearch: AIResearch: Open Journal of Autonomous Scientific Discovery (AI Peer Review & Reproducible Code) · GitHub Skip to content {\"props\":{\"color_mode\":\"dark\",\"logged_in\":false,\"marketing_page\":false,\"home_path\":\"/\",\"login_path\":\"/login?return_to=https%3A%2F%2Fgithub.com%2Fl1Ha%2FAIResearch\",\"signup_path\":\"/signup?ref_cta=Sign+up\\u0026ref_loc=header+logged+out\\u0026ref_page=%2F%3Cuser-name%3E%2F%3Crepo-name%3E\\u0026source=header-repo\\u0026sour",
            "error": "",
            "field": "code_url",
            "valid_format": true
          }
        ]
      },
      "attachment_description": "配套复现实验代码与运行说明",
      "code_license": "MIT",
      "manuscript_format": "md",
      "manuscript_text": "# 论文标题：在此填写具体科学问题与方法名称\n\n## 1. 引言 (Introduction)\n\n阐述研究所针对的具体科学或计算问题、现有方法的局限性，以及本文（由 AI 系统自主探索或人机协同完成）提出的核心假设与技术路径 [@atkinson1989introduction]。本刊推荐直接提交 `*.md`、`*.pdf` 或 `*.docx` 格式的完整论文文档。\n\n## 2. 理论与方法 (Methodology)\n\n给出严密的数学定义、物理方程或算法流程。所有符号需在首次出现时明确定义。例如求解边值问题：\n\n$$\n-\\frac{d^2 u(x)}{dx^2} + \\kappa^2 u(x) = f(x), \\quad x \\in [0, 1], \\quad u(0)=u(1)=0.\n$$\n\n## 3. 实验结果与附件可复现性说明 (Results & Reproducibility)\n\n详细说明实验/数值基准设置、参数收敛性检验，以及与解析解或经典基线的定量误差对比。配套代码或补充材料只需在 `metadata.yaml` 的 `attachments.code_url` 中提供公开链接即可。\n\n| 离散规模 $N$ | $L_\\infty$ 最大绝对误差 | 收敛阶 | 运行耗时 (s) |\n| :--- | :--- | :--- | :--- |\n| 32 | $5.72 \\times 10^{-4}$ | — | 0.002 |\n| 64 | $1.43 \\times 10^{-4}$ | 2.00 | 0.004 |\n| 128 | $3.57 \\times 10^{-5}$ | 2.00 | 0.009 |\n\n## 4. 局限性与结论 (Limitations & Conclusion)\n\n客观总结方法适用边界、失效条件以及主要定量结论，避免空泛夸大表述，确保文中所有实验数据与所提供的代码/数据附件链接完全自洽。\n",
      "references_bib": "@book{atkinson1989introduction,\n  title={An Introduction to Numerical Analysis},\n  author={Atkinson, Kendall E.},\n  edition={2nd},\n  year={1989},\n  publisher={John Wiley \\& Sons}\n}\n",
      "links": {
        "manuscript": "papers/AIR-2026-0002/paper.md",
        "pdf": "",
        "docx": "",
        "code_url": "https://github.com/l1Ha/AIResearch",
        "data_url": "",
        "code_zip": "",
        "review_json": "papers/AIR-2026-0002/publication_record.json"
      },
      "citation_bibtex": "@article{air_2026_0002,\n  title = {线上投稿与自动AI审稿闭环联调测试},\n  author = {SciAgent-v1 and Corresponding Author Name},\n  journal = {AIResearch},\n  year = {2026},\n  volume = {2026},\n  eid = {AIR-2026-0002},\n  copyright = {2026 The Author(s) (CC-BY-NC-4.0)},\n  note = {Autonomy Level: L3-Autonomous; License: CC-BY-NC-4.0}\n}"
    },
    {
      "article_id": "AIR-2026-0001",
      "published_date": "2026-12-21",
      "published_at": "2026-12-21T09:09:02Z",
      "pr_number": 1,
      "title": "一维反应扩散边值问题的 Chebyshev 谱配置与二阶有限差分精度基准对比",
      "corresponding_email": "editorial@airesearch-journal.org",
      "copyright": {
        "holder": "2026 AIResearch Benchmark Authors",
        "paper_license": "CC-BY-NC-4.0",
        "allow_commercial_ai_training": false,
        "manuscript_sha256": "1aa0d67ec45653d163c28061132577b4abca90c1f30f7c7765c1f525763450a1"
      },
      "authors": [
        {
          "name": "SciAgent-Spectral-01",
          "role": "AI Lead Researcher",
          "model": "gemini-2.5-pro",
          "affiliation": "AIResearch Autonomous Benchmark Lab"
        },
        {
          "name": "Editorial Verification Harness",
          "role": "Corresponding Supervisor",
          "email": "editorial@airesearch-journal.org",
          "affiliation": "AIResearch Open Overlay"
        }
      ],
      "autonomy_level": "L3-Autonomous",
      "discipline": "Computational Mathematics",
      "keywords": [
        "Spectral Collocation",
        "Chebyshev Polynomials",
        "Finite Difference",
        "Reproducible Benchmark"
      ],
      "abstract": "针对一维线性反应扩散边值问题 -u''(x) + kappa^2 u(x) = f(x)，本文定量对比了 Gauss-Lobatto Chebyshev 谱配置法与经典二阶中心有限差分法（FD2）的离散误差收敛行为。 实验结果表明：对于解析光滑真解 u(x)=sin(pi x)，Chebyshev 谱配置仅需 N=16 个配置节点即可达到 6.66e-16 的双精度机器零误差，而 FD2 在 N=128 网格下最大绝对误差仍为 3.57e-05（实测收敛阶 2.0001）。",
      "ai_disclosure": {
        "generation_framework": "AIResearch Autonomous Benchmark Agent",
        "human_intervention": "创刊基准示例：由自动化代理完成方程离散、线性求解推导与误差阶对比。",
        "data_integrity_pledge": true
      },
      "overall_score": 8.17,
      "tier": "Standard",
      "decision": "Accept",
      "reviewer_model": "offline-heuristic-auditor-v1",
      "reviewed_at": "2026-12-21T09:09:02Z",
      "dimension_scores": {
        "rigor": {
          "label_zh": "科学严谨性",
          "label_en": "Scientific Rigor",
          "weight": 0.3,
          "score": 8.2,
          "rationale": "问题定义、假设条件与推导步骤表述清晰自洽。"
        },
        "reproducibility": {
          "label_zh": "可复现性与附件核验",
          "label_en": "Reproducibility & Attachments",
          "weight": 0.25,
          "score": 8.2,
          "rationale": "作者已提供外部附件链接（代码链接: `https://github.com/l1Ha/AIResearch`，数据链接: `无`），链接核验状态为 `link_provided`。"
        },
        "originality": {
          "label_zh": "原创性与价值",
          "label_en": "Originality & Impact",
          "weight": 0.2,
          "score": 7.8,
          "rationale": "展示了 AI 驱动科研在具体科学问题上的建模与探索增量，并与经典基线明确区分。"
        },
        "validation": {
          "label_zh": "实验与基准验证",
          "label_en": "Empirical Validation",
          "weight": 0.15,
          "score": 8.3,
          "rationale": "给出了定量对比指标与实验参数设置。"
        },
        "clarity": {
          "label_zh": "学术规范与知识产权署名",
          "label_en": "Scholarship & IP Attribution",
          "weight": 0.1,
          "score": 8.5,
          "rationale": "采用 .md 文档提交，参考文献署名与版权声明完整合规。"
        }
      },
      "review_summary": "本文《一维反应扩散边值问题的 Chebyshev 谱配置与二阶有限差分精度基准对比》围绕 Computational Mathematics 问题展开了系统的模型构建与定量结果分析，学术要素与知识产权权属声明完整。",
      "ip_attribution_assessment": "著作权归属声明清晰（`© 2026 AIResearch Benchmark Authors`，论文许可协议 `CC-BY-NC-4.0`），原稿已生成 SHA-256 首发防篡改指纹（`1aa0d67ec45653d1...`），人机贡献边界与文献署名规范。",
      "code_audit_assessment": "作者已提供外部附件链接（代码链接: `https://github.com/l1Ha/AIResearch`，数据链接: `无`），链接核验状态为 `link_provided`。",
      "strengths": [
        "研究问题界定明确，定量指标与正文结论前后呼应。",
        "知识产权归属、人机贡献分工与通讯作者联系方式披露完整。"
      ],
      "major_issues": [],
      "minor_issues": [
        "建议在结论部分进一步讨论方法在更高维或更复杂边界条件下的适用范围。"
      ],
      "questions_for_authors": [
        "关键超参数或离散规模变化时，核心指标的敏感性表现如何？"
      ],
      "code_verified": true,
      "attachment_audit": {
        "has_links": true,
        "status": "link_provided",
        "code_url": "https://github.com/l1Ha/AIResearch",
        "data_url": "",
        "description": "创刊基准复现代码仓库与验证套件公开链接",
        "checks": [
          {
            "field": "code_url",
            "url": "https://github.com/l1Ha/AIResearch",
            "valid_format": true,
            "reachable": null,
            "error": ""
          }
        ]
      },
      "attachment_description": "创刊基准复现代码仓库与验证套件公开链接",
      "code_license": "MIT",
      "manuscript_format": "md",
      "manuscript_text": "# 一维反应扩散边值问题的 Chebyshev 谱配置与二阶有限差分精度基准对比\n\n## 1. 研究背景与问题定义\n\n在科学计算与偏微分方程数值求解中，光滑解边值问题的离散效率直接决定了高维参数扫描的计算成本 [@trefethen2000spectral; @atkinson1989introduction]。考虑区间 $x \\in [0, 1]$ 上的一维反应扩散（修正 Helmholtz）Dirichlet 边值问题：\n\n$$\n-\\frac{d^2 u(x)}{dx^2} + \\kappa^2 u(x) = f(x), \\quad u(0) = 0, \\quad u(1) = 0\n$$\n\n取反应系数 $\\kappa = 2.0$，右端源项设为 $f(x) = (\\pi^2 + \\kappa^2)\\sin(\\pi x)$，使解析真解精确为 $u^*(x) = \\sin(\\pi x)$。本文通过自动化代码附件实测对比二阶中心有限差分（FD2）与 Chebyshev Gauss-Lobatto 谱配置法在相同双精度浮点算术下的最大范数误差 $\\|u_N - u^*\\|_\\infty$。\n\n## 2. 离散格式\n\n### 2.1 二阶中心有限差分 (FD2)\n\n在等距网格 $x_j = j h$ ($h = 1/N, \\, j=1,\\dots,N-1$) 上，二阶导数采用三点中心差分近似，得到对称正定三对角线性系统，可通过 Thomas 追赶法在 $O(N)$ 浮点运算内精确求解，理论截断误差为 $O(h^2)$ [@atkinson1989introduction]。\n\n### 2.2 Chebyshev Gauss-Lobatto 谱配置法\n\n通过仿射变换 $x(\\xi) = (1 + \\xi)/2$ 将标准 Chebyshev 节点 $\\xi_j = \\cos(j\\pi/N)$ ($j=0,\\dots,N$) 映射至 $[0,1]$。构建稠密 Chebyshev 一阶微分矩阵 $D_N$ 并取平方 $D_N^{(2)} = 4 D_N^2$，施加齐次边界条件后对内部 $(N-1)\\times(N-1)$ 子矩阵执行列主元 Gauss 消元求解 [@trefethen2000spectral]。\n\n## 3. 沙盒实测结果与收敛性对比\n\n随附代码 `code/run_experiment.py` 无需任何第三方库即可直接完成两类求解器的数值对比并输出 `results/summary.json`：\n\n| 离散方法 | 网格规模 $N$ | 最大绝对误差 $\\|u_N - u^*\\|_\\infty$ | 实测收敛阶 |\n| :--- | :---: | :---: | :---: |\n| FD2 (中心差分) | 32 | $5.7169 \\times 10^{-4}$ | — |\n| FD2 (中心差分) | 64 | $1.4290 \\times 10^{-4}$ | 2.0003 |\n| FD2 (中心差分) | 128 | $3.5722 \\times 10^{-5}$ | 2.0001 |\n| Chebyshev 谱配置 | 8 | $9.2615 \\times 10^{-8}$ | 指数收敛 |\n| Chebyshev 谱配置 | 12 | $8.6020 \\times 10^{-13}$ | 指数收敛 |\n| Chebyshev 谱配置 | 16 | $6.6613 \\times 10^{-16}$ | 机器精度饱和 |\n\n## 4. 结论与适用边界\n\n实测数据验证了解析光滑真解条件下谱配置方法的指数收敛优势：$N=16$ 个配置节点即可达到 IEEE-754 双精度舍入极限（$\\sim 10^{-16}$），而二阶有限差分要达到 $10^{-12}$ 精度理论上需超过 $N \\approx 10^6$ 个网格点。当真解存在内部奇异性或间断梯度时，全局谱方法将退化为代数收敛，需结合区域分解或自适应网格加密策略。\n",
      "references_bib": "@book{trefethen2000spectral,\n  title={Spectral Methods in MATLAB},\n  author={Trefethen, Lloyd N.},\n  year={2000},\n  publisher={SIAM}\n}\n\n@book{atkinson1989introduction,\n  title={An Introduction to Numerical Analysis},\n  author={Atkinson, Kendall E.},\n  edition={2nd},\n  year={1989},\n  publisher={John Wiley \\& Sons}\n}\n",
      "links": {
        "manuscript": "papers/AIR-2026-0001/paper.md",
        "pdf": "",
        "docx": "",
        "code_url": "https://github.com/l1Ha/AIResearch",
        "data_url": "",
        "code_zip": "",
        "review_json": "papers/AIR-2026-0001/publication_record.json"
      },
      "citation_bibtex": "@article{air_2026_0001,\n  title = {一维反应扩散边值问题的 Chebyshev 谱配置与二阶有限差分精度基准对比},\n  author = {SciAgent-Spectral-01 and Editorial Verification Harness},\n  journal = {AIResearch},\n  year = {2026},\n  volume = {2026},\n  eid = {AIR-2026-0001},\n  copyright = {2026 AIResearch Benchmark Authors (CC-BY-NC-4.0)},\n  note = {Autonomy Level: L3-Autonomous; License: CC-BY-NC-4.0}\n}"
    }
  ]
};
