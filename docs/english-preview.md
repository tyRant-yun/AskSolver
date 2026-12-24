# English preview: read a saved study

Select **English (Preview)** in the product header, then **Study → Open study → Study library**. Open an existing compatible archive. The action line includes the board, the pot, the player to act, each available action and a way back to the previous decision. Open the AI assistant to ask a question about that node. User-created study names and past answers stay in their original language.

The switch takes effect in place. Chinese remains the default for existing users. This slice saves the explicit choice in the current browser/WebView origin. It does not yet sync a preference to native Windows dialogs or across a change of localhost port. Practice, solve setup, advanced archive/recovery details, matrix filters and drill-downs, AI configuration/suggestions/evidence and native update messages are not fully translated. English UI does not by itself mean English knowledge retrieval or equivalent coaching quality has been validated.

## Review and acceptance

- `src/i18n/catalog.ts`, `product-locale.ts`: typed display copy; no mutation to route, study, selected node or draft on language switch. Unknown preference falls back to Chinese.
- `action-label.ts`, `SpotLine.tsx`: a raise **to** 15 bb can be 50% **of the pot after calling**. A 120% pot bet is not a 120% action frequency. Percentages/EV/reach and archive/action IDs are computed once and never parsed back from translated labels.
- `contracts/product-locale.ts`, `contracts/research-agent.ts`, `agent-client.ts`, `agent-engine.ts`: optional enum-only locale hint. Explicit answer-language request wins; else match the current question; only ambiguous questions use UI language. Inputs, evidence and tools retain their schema and units.
- Candidate gate, no solve or provider call needed: `node --import tsx --test tests/solver/product-locale.test.ts`, `tests/journeys/english-preview.spec.ts`. Then open the same existing archive and action line in both languages. Check the same study and selected node, action sizes, frequencies, EV and missing-value display; compare screenshots and check keyboard focus at 125% zoom. Before claiming full support, validate an actual English question, a Chinese follow-up and a change of node using the packaged product.
