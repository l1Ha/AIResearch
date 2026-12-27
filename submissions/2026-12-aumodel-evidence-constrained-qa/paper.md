# AuModel: Evidence-Constrained Runtime Question Answering with Typed Relations and Selective Abstention

**Authors:** AuModel Research Team  
**Corresponding author:** human corresponding-author details are required before submission  
**Discipline:** Computer Science / Artificial Intelligence  
**Paper license:** CC-BY-NC-4.0

## Abstract

Large language models can answer questions fluently even when a supplied document does not support the answer. This paper presents AuModel, a training-free, material-driven question-answering engine designed around evidence traceability and selective abstention. AuModel treats the runtime material as the only knowledge source, combines BM25 retrieval with symbolic extraction, resolves entity and relation bindings, routes questions to typed operators, aggregates multiple perturbed evidence paths, and audits every answer against cited source spans. When the requested relation or value is not supported, the system returns an explicit abstention. The design also includes deterministic arithmetic and formula solving, table normalization, bounded state simulation, conflict detection, and material-derived self-probes. On the repository's 321-case regression benchmark, AuModel achieved 321/321 cases, including 35 explicit abstention cases. A fixed-seed held-out evaluation built from 20 randomly sampled sentences of an official Chinese government report achieved 12/12 cases after two general mechanism fixes: numeric attribute hard constraints, relation-aware list extraction, and routing of progress questions away from lifecycle-state extraction. These results establish implementation-level behavior and a small excerpt-level evaluation, not broad out-of-domain generalization. The paper formalizes the system as evidence-constrained selective prediction and documents its failure modes, provenance protocol, and reproducibility requirements.

**Keywords:** retrieval-augmented question answering; evidence grounding; selective prediction; abstention; symbolic information extraction; relation binding; provenance

## 1. Introduction

Question answering over user-provided documents has a failure mode that is especially costly in technical and administrative settings: a system may retrieve a nearby sentence, produce a plausible value, and cite a source that does not actually support the requested relation. A citation by itself therefore does not guarantee faithfulness. A reliable system needs to bind an answer to the requested entity, attribute, condition, and time scope, and it needs a defined behavior when that binding cannot be established.

AuModel studies a deliberately constrained alternative to parametric knowledge recall. The system does not use a training stage or external world knowledge for an answer. It ingests the supplied material at runtime, builds searchable and symbolic indexes, plans an operator sequence for the question, samples several retrieval/evidence paths, and accepts a candidate only after evidence and consistency checks. Its output is either an answer with traceable evidence or a fixed abstention: “资料中没有足够信息回答这个问题。”

The contributions of this work are:

1. a runtime architecture that unifies lexical retrieval, typed facts, entity aliases, relation slots, and task-specific symbolic operators;
2. an evidence acceptance protocol that combines citation audit, arithmetic verification, conflict handling, and selective abstention;
3. a bounded simulation layer that distinguishes source-supported state projection from unsupported forecasting;
4. a provenance-aware evaluation protocol separating synthetic regression, excerpt evaluation, and primary-source evaluation; and
5. an openly inspectable implementation with machine-readable benchmark metrics.

The central claim is intentionally limited: AuModel is an engineering design for evidence-constrained document QA, and the reported scores measure the listed cases and materials. They do not establish general intelligence, universal factuality, or performance on unseen examinations.

## 2. Related Work and Theoretical Foundations

### 2.1 Retrieval-augmented question answering

Retrieval-augmented generation (RAG) combines a parametric generator with a non-parametric document store [1]. AuModel shares the principle that answer construction should consult an external document store, but makes the runtime material the exclusive knowledge source and exposes symbolic intermediate facts rather than relying on a generative decoder to synthesize the final fact. The system is therefore closer to a retrieval-and-verification pipeline than to end-to-end generative RAG.

### 2.2 Probabilistic relevance and BM25

The lexical retrieval layer uses BM25-style term relevance [2]. For a query $q$ and document chunk $d$, the classical score is a weighted sum of inverse-document-frequency terms with length normalization. AuModel augments the lexical score with entity, unit, relation, and task cues. Retrieval is a candidate-generation mechanism; it is not treated as proof of the answer.

### 2.3 Selective prediction and abstention

Selective question answering frames the system as choosing between answering and abstaining, with a coverage--risk trade-off [3]. AuModel implements a rule- and evidence-based selective predictor. Its acceptance decision depends on evidence availability, relation compatibility, subject ownership, operator reliability, self-probe certification, conflicts, and an abstention threshold. This design is motivated by the observation that confidence alone can be overconfident under domain shift [3].

### 2.4 Provenance and citation faithfulness

Evidence correctness and citation faithfulness are distinct properties: a citation may be topically related while failing to support the generated claim [4]. AuModel therefore records source chunk, sentence span, operator, and audit outcome. The audit asks whether the cited evidence supports the exact claim, not merely whether it is relevant to the question.

### 2.5 Symbolic reasoning over typed facts

The system represents extracted information as typed facts and relation-bearing triples. This supports deterministic operations such as arithmetic, comparison, aggregation, date ordering, and condition checking. The approach is related to semantic parsing and programmatic reasoning, but uses lightweight document-derived structures instead of a fixed external ontology. Terms are mined from the material, and relation slots are constrained by the question and local source syntax.

## 3. Problem Definition

Let $M$ be the supplied material, $q$ a user question, and $E(M)$ the set of source spans extracted from $M$. AuModel computes either an answer claim $c$ or abstention $\bot$:

$$
f(M,q) \in \{c,\bot\}.
$$

An answer claim is accepted only if it has an evidence set $e \subseteq E(M)$ and satisfies the following predicate:

$$
\operatorname{Accept}(c,e,q,M) =
\operatorname{Support}(c,e,q)
\land \operatorname{Bind}(c,q)
\land \operatorname{Consistent}(c,e)
\land \operatorname{Auditable}(c,e).
$$

Here, `Support` checks that the source span states or deterministically entails the claim; `Bind` checks subject, attribute, relation, condition, and time compatibility; `Consistent` checks arithmetic, duplicate values, and conflicts; and `Auditable` requires a recoverable citation. If the predicate fails, the system should return $\bot$ rather than fill the missing relation from a nearby value or external knowledge.

For selective evaluation, let $A$ be the number of answered cases, $CA$ correct answers, $IA$ incorrect answers, $CR$ correct abstentions, and $IR$ incorrect abstentions. We report:

$$
N = CA + IA + CR + IR,
\qquad
\text{accuracy} = \frac{CA+CR}{N},
$$

along with answered coverage $A/N$, incorrect-answer rate $IA/N$, and incorrect-abstention rate $IR/N$. This separates “the system answered often” from “the system made a supported decision.”

## 4. System Design

### 4.1 Ingestion and knowledge base

The material loader supports plain text, Markdown, structured text, CSV/TSV, JSON/JSONL, YAML, HTML, XML, logs, source files, and text-extractable PDFs. Documents are cleaned and split into sentence- and chunk-level spans. Markdown, CSV/TSV, and HTML tables are normalized into row-aware facts so that a cell remains attached to its row and column semantics.

The runtime knowledge base stores document metadata, chunks, an inverted index, BM25 statistics, extracted numeric/date facts, aliases, triples, ownership relations, formulas, rules, and simulation transitions. No fact is added from a source outside the material supplied for the query.

### 4.2 Retrieval

Chinese text is indexed using CJK bigrams and material-derived terms; English and numeric content uses token-level indexing with lightweight normalization. BM25 produces initial candidates. Query expansion and scoring use question entities, units, attribute markers, relation cues, and time conditions. Retrieval perturbation is used only to explore evidence paths; sampling is not a substitute for evidence.

### 4.3 Planner and typed operators

The planner maps a question to a task type such as numeric lookup, multi-entity extraction, comparison, list, definition, procedure, cause, state, timeline, rule check, summary, or open exploration. Operators then work over retrieved facts and source spans. Important constraints include:

- numeric facts carry units, labels, subject context, conditions, and time scope;
- relation slots prevent a value for one attribute from answering a question about another;
- subject ownership prevents adjacent entities or rows from borrowing each other's values;
- list extraction prefers explicit enumerations in the source sentence;
- table operations preserve column-to-entity bindings;
- formula answers expose operands and the deterministic calculation;
- state projection filters by explicit lifecycle and time cues;
- forecasting without a source-provided law is routed to abstention.

### 4.4 Entity and relation binding

Alias and identity indexes resolve references only when type and context are compatible. A relation claim is represented conceptually as $(s,r,o)$, where $s$ is the subject, $r$ the requested relation or attribute, and $o$ the value or object. Candidate facts are rejected when their attribute context does not contain the requested marker or when the condition and time scope are incompatible.

This layer is essential for negative evidence. The absence of the requested attribute in a retrieved sentence is not evidence that another numeric attribute can substitute for it. For example, a sentence stating that a bond will support bank capital replenishment cannot answer an unsupported question about the number of percentage points by which a capital-adequacy ratio will increase.

### 4.5 Multi-path sampling and aggregation

Each query can run across several seeds, retrieval perturbations, and operator paths. Candidate claims are grouped by normalized answer and ranked using answer agreement, evidence score, citation recoverability, operator reliability, and audit results. Agreement raises stability but never creates source support. The final claim is selected only after verification.

### 4.6 Verification and selective abstention

The verifier checks citation presence and span recoverability, arithmetic operands and units, entity ownership, relation compatibility, temporal conditions, conflicts, and self-probe certification. If evidence is insufficient, the claim is rejected. A rejected claim becomes explicit abstention rather than an ungrounded completion.

### 4.7 Bounded simulation

AuModel distinguishes four operations: current-state projection, forward folding of explicitly planned transitions, intervention replay over documented transitions, and forecasting. The first three remain within source-defined facts and transitions. Forecasting requires an external law or trend assumption and is therefore not silently performed; unsupported forecasts abstain.

## 5. Experimental Protocol

### 5.1 Provenance classes

Results are classified as follows:

- **Class C, synthetic regression:** authored fixtures designed to test mechanisms. These measure implementation regression coverage.
- **Class B, excerpt evaluation:** manually selected or transcribed source excerpts. These measure behavior on the supplied excerpts, not full-document out-of-domain performance.
- **Class A, primary-source evaluation:** an original official document or faithful local copy, with URL, publication date, retrieval date, hash, and exact supporting spans recorded for each case.

Expected answers are fixed before execution and are not inferred from model outputs. Each external case records its evidence class, source metadata, question, expected answer or explicit abstention, supporting span or insufficiency reason, actual answer, cited evidence, and outcome.

### 5.2 Evaluations completed

The repository regression benchmark contains 321 cases spanning numeric, list, multi-hop, table, date, comparison, definition, identity, causal, rule, simulation, and abstention tasks. It is an internal benchmark and is not presented as an unseen-source evaluation.

A second evaluation used a fixed seed (`20261227`) to sample 20 sentences from a local faithful copy of the Chinese government’s 2025 Government Work Report. Twelve questions were fixed in advance: ten answerable questions covering numeric, status, list, policy, and progress relations, and two questions whose requested values were deliberately absent. The material provided to the model was the sampled sentence excerpt, not the complete document. Two errors were found before the final run: a numeric attribute mismatch, and a relation-routing failure. General fixes were applied and retained as regression behavior.

### 5.3 Results

| Evaluation | Class | Cases | Correct | Answered | Correct abstentions | Incorrect answers | Incorrect abstentions |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Repository benchmark | C | 321 | 321 | 284 | 35 | 0 | 0 |
| Government-report random-sentence held-out set | B/A source, B material presentation | 12 | 12 | 10 | 2 | 0 | 0 |

The first row demonstrates no regression on the repository benchmark under the tested configuration. The second row demonstrates behavior on a small, fixed-seed excerpt set from a new official source. It does not justify a claim of general cross-domain performance. The third-round sampling from a different official source was started but not completed and is excluded from all scores.

### 5.4 Error-driven revisions

The held-out run exposed three distinct mechanisms:

1. **Attribute mismatch:** a question about a capital-adequacy ratio was answered with an unrelated “20 yuan” value because both the question and candidate contained a generic “increase” cue. Adding the requested attribute to hard numeric matching forced abstention.
2. **Relation coverage:** a question asking which trade list was proposed was initially rejected despite an explicit “cross-border services trade negative list” sentence. A general list relation pattern was added.
3. **Task routing:** a question asking what progress had been made was routed to lifecycle-state extraction. Routing progress questions to open relation extraction allowed the explicit “capacity steadily improved” span to be returned.

These changes were tested against 218 unit tests and the 321-case repository benchmark after modification.

## 6. Reproducibility and Data Availability

The implementation is Python 3.13-compatible and uses the standard library for core functionality. The repository includes source code, local demonstration material, synthetic benchmark cases, provenance rules, and test cases. The full external official-source artifacts are kept outside the repository workspace used for this manuscript; their metadata and evaluation descriptions identify the source class and limitations.

The submission package should provide the following direct machine-readable resources once the public repository URL is supplied:

1. source code repository;
2. `metrics.json` containing the table above and per-evaluation denominators;
3. structured case data or a schema/API URL for the benchmark records; and
4. machine-readable Markdown, JSON, Python, and BibTeX formats.

## 7. Limitations and Threats to Validity

The evaluation is small and partly excerpt-based. The internal benchmark is authored and may share assumptions with the implementation. The 12-case held-out set is random at the sentence-selection stage but not a statistically powered benchmark, and its questions were written by the evaluator. Results may change with document segmentation, OCR quality, language, table complexity, conflicting sources, and unsupported paraphrases. Abstention thresholds also trade coverage against risk and require calibration on representative workloads. Citation recoverability does not prove that every semantic implication is valid; human review remains necessary for high-risk use.

The system intentionally avoids using external world knowledge in the answer path. This improves provenance discipline but limits questions requiring unstated commonsense, background facts, or external verification. The paper therefore makes no claim that AuModel replaces general-purpose language models.

## 8. Conclusion

AuModel is a runtime, evidence-constrained question-answering architecture in which retrieval proposes candidates, typed relations bind them to the question, symbolic operators perform bounded reasoning, and verification decides whether to answer or abstain. The current results show complete performance on the repository regression suite and perfect performance on a small fixed-seed government-report excerpt evaluation after general mechanism fixes. The principal scientific value of the system is the explicit operationalization of support, binding, auditability, and abstention, together with a provenance-aware reporting protocol. Larger, independently authored, cross-source evaluations are required before making broader claims.

## Human–AI contribution statement

The human researcher is responsible for the research objective, system direction, evaluation standards, provenance distinctions, final interpretation, and submission decision. AI assistance was used for code inspection, drafting, organization, and analysis of recorded outputs. No AI-generated claim is treated as a substitute for source verification. The manuscript does not claim an AI system as the sole corresponding author.

## Competing interests

None declared.

## References

1. Lewis, P., Perez, E., Piktus, A., et al. Retrieval-Augmented Generation for Knowledge-Intensive NLP Tasks. *Advances in Neural Information Processing Systems*, 2020. https://proceedings.neurips.cc/paper/2020/hash/6b493230205f780e1bc26945df748e1e5-Paper.pdf
2. Robertson, S. and Zaragoza, H. The Probabilistic Relevance Framework: BM25 and Beyond. *Foundations and Trends in Information Retrieval*, 2009. https://doi.org/10.1561/1500000019
3. Kamath, A., Jia, R., and Liang, P. Selective Question Answering under Domain Shift. *Proceedings of ACL*, 2020. https://aclanthology.org/2020.acl-main.503/
4. Liu, Y., et al. Correctness is not Faithfulness in Retrieval Augmented Generation Attributions. *Proceedings of ICTIR*, 2025. https://doi.org/10.1145/3731120.3744592

