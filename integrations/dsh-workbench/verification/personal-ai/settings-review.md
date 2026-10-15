# Personal settings placement review

Scope: `ffcafb0` → `1a11b9a5cf997384b8b8f67bbcfbc8da6136746b`, bounded follow-up “放到个人配置页面”. Reviewed the packaged diff, changed source and the necessary installed official settings/build/CI contracts. The existing business API/ownership implementation was not reopened.

## Strengths

- `integrations/dsh-workbench/src/client.tsx:158` registers the page through the official `settings.section` contract; the previous sidebar AI link is removed. The declared client dependency is present in `integrations/dsh-workbench/package.json:21`.
- `frontend/apps/website/src/features/personal-ai/PersonalAiPage.tsx:8` reuses the existing form with a presentation-only embedded flag. Its existing abort/generation/listener cleanup remains intact, and the official shell renders only the selected section. Changing sections therefore discards unsaved component state. Identity-keyed mounting also preserves the existing account transition boundary.
- Stylesheet ownership is explicit: the website imports CSS in its app entry; the native build imports CSS as text and appends it to the owned style element. Explicit React imports cover the native classic JSX build, including the imported Brand component.
- `frontend/apps/website/src/features/personal-ai/personal-ai.css:2` scopes native token overrides to the embedded page. Responsive shell overrides additionally require the settings modal to contain this section, so other active settings pages retain their original layout.
- `backend/scripts/verify-personal-ai-native.ts:19` uses a fresh owned dsh home, unique fixture directory, dynamic port, allowlisted environment and independent API origin over the existing disposable workspace. It checks the delivered compiled client, persistence/readback, section unmount, themes and mobile placement; its cleanup targets only its own process/API/config. The existing browser CI step invokes the complete runner, and CI rejects the local `--native-only` filter.

## Issues

### Critical (Must Fix)
None found.

### Important (Should Fix)
None found.

### Minor (Nice to Have)
None found within this bounded change.

## Recommendations

Keep the documented boundary in release reporting: this proves personal settings placement and persistence for the controlled fixture administrator. It does not establish per-user native runtime isolation or real model use. No additional blocking changes are recommended.

## Assessment

**Ready to merge? Yes**, for this bounded follow-up.

The implementation matches the requested native Settings placement without altering business ownership or the native administrator gate. Review found no actionable regression in section lifecycle, stylesheet loading, scoped layout/theme behavior, or fixture/CI integration.

Validation considered: parent-provided fresh frontend 228/host 146 passing results, builds/typechecks, all 15 browser acceptance groups, `completed:true`, `workspaceCleanup:true`, `servedClientMatches:true`, and parent visual inspection of desktop/dark/390px images. These suites were not rerun during review. The checked-in report was inspected; remote exact-head CI remains unverified and is not claimed here.

Review was read-only apart from this requested ignored report; no checkout source, index, HEAD, database or service was changed.
