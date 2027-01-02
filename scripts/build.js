import { mkdir, rm, writeFile, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { analyticsTags, buildMeasurementClientScript, resolveBuildMarker, siteOrigin, sitePages } from '../src/site.js';

const root = new URL('../', import.meta.url).pathname;
const dist = join(root, 'dist');

const styles = `:root{color-scheme:light dark;--bg:#F6F3EC;--surface:#fff;--surface-alt:#EEF2F7;--ink:#142033;--muted:#5F6B7A;--line:#D8E0EA;--primary:#1D3557;--teal:#2A9D8F;--amber:#F4A261;--coral:#E76F51;--green:#4DAA57;--gold:#E9C46A;--card-grad:linear-gradient(180deg,#fff,rgba(238,242,247,.92));--hero-grad:linear-gradient(135deg,rgba(255,255,255,.92),rgba(238,242,247,.86));--shadow:0 24px 70px rgba(20,32,51,.12);--radius:20px}html[data-theme=dark]{color-scheme:dark;--bg:#0f172a;--surface:#172033;--surface-alt:#111827;--ink:#f8fafc;--muted:#cbd5e1;--line:#334155;--primary:#93c5fd;--teal:#5eead4;--amber:#fbbf24;--coral:#fb7185;--green:#86efac;--gold:#facc15;--card-grad:linear-gradient(180deg,#172033,#111827);--hero-grad:linear-gradient(135deg,rgba(23,32,51,.95),rgba(17,24,39,.9));--shadow:0 24px 70px rgba(0,0,0,.32)}@media (prefers-color-scheme:dark){:root:not([data-theme=light]){color-scheme:dark;--bg:#0f172a;--surface:#172033;--surface-alt:#111827;--ink:#f8fafc;--muted:#cbd5e1;--line:#334155;--primary:#93c5fd;--teal:#5eead4;--amber:#fbbf24;--coral:#fb7185;--green:#86efac;--gold:#facc15;--card-grad:linear-gradient(180deg,#172033,#111827);--hero-grad:linear-gradient(135deg,rgba(23,32,51,.95),rgba(17,24,39,.9));--shadow:0 24px 70px rgba(0,0,0,.32)}}*{box-sizing:border-box}html{scroll-behavior:smooth;overflow-x:hidden}html,body{max-width:100%;min-width:0}body{margin:0;overflow-x:hidden;font-family:"DM Sans","Source Sans 3",ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif;color:var(--ink);background:radial-gradient(circle at 12% -8%,rgba(244,162,97,.34),transparent 34%),radial-gradient(circle at 92% 0,rgba(42,157,143,.18),transparent 30%),linear-gradient(180deg,#fbf8f1 0,#f6f3ec 44%,#f8fafc 100%);line-height:1.6}a{color:var(--primary);text-decoration-thickness:2px;text-underline-offset:4px}a:focus-visible,button:focus-visible,input:focus-visible,summary:focus-visible{outline:3px solid rgba(244,162,97,.75);outline-offset:3px}.site-header,.site-footer{padding:16px clamp(16px,4vw,56px);background:color-mix(in srgb,var(--surface) 92%,transparent);border-bottom:1px solid var(--line);backdrop-filter:blur(14px)}.site-header{display:flex;justify-content:space-between;gap:16px;align-items:center;position:sticky;top:0;z-index:5}.brand{display:flex;gap:10px;align-items:center;font-family:Sora,"Space Grotesk",ui-sans-serif,sans-serif;font-weight:900;color:var(--ink);text-decoration:none;letter-spacing:-.03em}.brand-mark{display:inline-grid;place-items:center;width:36px;height:36px;border-radius:14px;background:linear-gradient(135deg,var(--primary),var(--teal));color:#fff;box-shadow:0 10px 22px rgba(29,53,87,.22)}nav{display:flex;gap:14px;flex-wrap:wrap;align-items:center}nav a{font-weight:800;text-decoration:none;min-height:44px;display:inline-flex;align-items:center}nav a[aria-current=page]{color:var(--coral)}h1,h2,h3,.preview-score,.dashboard-score strong{font-family:Sora,"Space Grotesk",ui-sans-serif,sans-serif;letter-spacing:-.045em}h1{font-size:clamp(2.45rem,7vw,5.55rem);line-height:.96;margin:0 0 18px}h2{font-size:clamp(1.9rem,4vw,3.25rem);line-height:1.04;margin:0 0 14px}h3{font-size:1.25rem}.hero,.section{padding:clamp(48px,7vw,92px) clamp(16px,4vw,56px);max-width:1240px;margin:auto}.hero{display:grid;gap:32px}.home-system{grid-template-columns:minmax(0,1.06fr) minmax(330px,.74fr);background:var(--hero-grad);border:1px solid rgba(216,224,234,.95);border-radius:32px;margin-top:28px;box-shadow:var(--shadow);padding:clamp(28px,5vw,58px)}.calculator-hero,.hub-hero{grid-template-columns:minmax(0,1fr) minmax(330px,.72fr);align-items:center}.calculator-hero{max-width:1240px}.hero-copy{font-size:clamp(1.05rem,2vw,1.28rem);color:var(--muted);max-width:68ch}.eyebrow,.card-kicker,.preview-label{font-size:.78rem;text-transform:uppercase;letter-spacing:.12em;font-weight:900;color:var(--teal)}.button{display:inline-flex;min-height:48px;align-items:center;justify-content:center;padding:12px 20px;border-radius:999px;background:var(--primary);color:#fff;text-decoration:none;font-weight:900;box-shadow:0 16px 30px rgba(29,53,87,.22)}.button.secondary{background:var(--surface);color:var(--primary);border:1px solid var(--line);box-shadow:none}.cta-row{display:flex;gap:12px;flex-wrap:wrap;margin:24px 0}.hero-disclaimer,.fine-print,.microcopy{color:var(--muted);font-size:.95rem}.trust-row{display:flex;gap:8px;flex-wrap:wrap;margin-top:20px}.trust-row span,.band-legend span,.quick-links a,.links a{border:1px solid var(--line);background:color-mix(in srgb,var(--surface) 75%,transparent);border-radius:999px;padding:8px 12px;font-weight:800;color:var(--primary);text-decoration:none}.hero-panel,.note,.calculator-card,.result-panel,.matrix-card,.subject-card,.mini-hub-card,details,.table-wrap,.score-dashboard-visual,.weight-chart{background:color-mix(in srgb,var(--surface) 94%,transparent);border:1px solid var(--line);border-radius:var(--radius);box-shadow:0 18px 44px rgba(20,32,51,.08)}.preview-card,.score-dashboard-visual{padding:24px;position:relative;overflow:hidden;min-width:0}.preview-card:before,.score-dashboard-visual:before{content:"";position:absolute;inset:-80px -80px auto auto;width:190px;height:190px;border-radius:50%;background:rgba(244,162,97,.25)}.calculator-hero .score-dashboard-visual{display:grid;align-content:start;gap:14px}.calculator-hero .score-band-strip{margin-top:8px}.calculator-hero .target-strip{margin-top:10px}.preview-card strong,.dashboard-top b{display:block;font-size:1.45rem;font-family:Sora,"Space Grotesk",sans-serif}.preview-score{font-size:4.5rem;font-weight:900;color:var(--primary);line-height:1;margin:12px 0}.mini-bars{height:104px;display:flex;gap:10px;align-items:end;margin:16px 0}.mini-bars span{flex:1;border-radius:12px 12px 4px 4px;background:linear-gradient(180deg,var(--teal),var(--primary))}.popular-paths{grid-column:1/-1;display:grid;grid-template-columns:1.1fr repeat(3,1fr);gap:12px;padding:16px;border-radius:24px;background:color-mix(in srgb,var(--primary) 8%,transparent);border:1px solid color-mix(in srgb,var(--primary) 18%,transparent);margin-top:0}.popular-paths a{display:block;background:var(--surface);border:1px solid var(--line);border-radius:18px;padding:14px;text-decoration:none}.popular-paths b{display:block;color:var(--ink)}.popular-paths span{display:block;color:var(--muted);font-size:.92rem}.section-heading{max-width:780px;margin-bottom:28px}.two-col{display:grid;grid-template-columns:minmax(0,1fr) minmax(300px,.72fr);gap:28px;align-items:start}.subject-matrix,.matrix-grid,.mini-hub-grid,.guidance-grid,.structure-grid{display:grid;gap:16px}.subject-matrix-home{grid-template-columns:1fr;gap:18px}.featured-subject-row .subject-card{min-height:210px;display:grid;align-content:center;position:relative;overflow:hidden}.featured-subject-row .subject-card:after{content:"Featured APUSH dashboard path";position:absolute;right:22px;top:22px;border-radius:999px;background:rgba(29,53,87,.08);color:var(--primary);padding:8px 12px;font-weight:900;font-size:.82rem}.subject-grid-balanced{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:16px}.matrix-grid,.mini-hub-grid{grid-template-columns:repeat(auto-fit,minmax(210px,1fr))}.subject-card,.matrix-card,.mini-hub-card{display:block;padding:20px;text-decoration:none;color:var(--ink);min-width:0}.subject-card span,.matrix-card span{display:inline-flex;border-radius:999px;background:rgba(42,157,143,.12);color:var(--teal);padding:4px 10px;font-weight:900;font-size:.82rem}.subject-card strong,.matrix-card strong{display:block;margin:10px 0 6px;font-size:1.08rem}.subject-card em,.matrix-card em{display:block;color:var(--muted);font-style:normal}.subject-card.featured,.matrix-card.featured{background:linear-gradient(135deg,#fff,rgba(244,162,97,.18));border-color:rgba(244,162,97,.65);box-shadow:0 18px 40px rgba(244,162,97,.14)}.intro-strip,.cta-band{background:var(--primary);color:#fff;border-radius:28px;display:flex;align-items:center;justify-content:space-between;gap:20px}.intro-strip .quick-links{display:flex;gap:10px;flex-wrap:wrap}.steps{padding-left:20px}.note{padding:22px}.v5-apush-followup{padding-top:18px}.v5-followup-shell{display:grid;gap:22px}.v5-followup-heading{max-width:860px;margin-bottom:0}.v5-followup-heading p{max-width:72ch;margin:0}.v5-followup-grid{display:grid;grid-template-columns:minmax(0,1.08fr) minmax(320px,.92fr);gap:20px;align-items:start}.v5-followup-primary,.v5-followup-secondary{min-width:0}.v5-followup-primary .study-plan-panel,.v5-followup-secondary .reference-accordions{height:100%}.calculator-workspace{padding-top:24px}.calculator-card{padding:24px;display:grid;grid-template-columns:minmax(0,.6fr) minmax(340px,.4fr);gap:22px;align-items:stretch}.calculator-card .card-kicker,.calculator-card .input-grid,.calculator-card .input-helper{grid-column:1}.calculator-card .result-panel{grid-column:2;grid-row:1/4}.calculator-card .card-kicker{align-self:start;margin-bottom:0}.input-grid{display:grid;grid-template-columns:repeat(2,minmax(210px,1fr));gap:16px;margin:14px 0 0}.input-grid label{display:grid;grid-template-columns:minmax(118px,1fr) auto;gap:7px 12px;align-items:center;padding:16px;border-radius:20px;background:var(--surface-alt);border:1px solid var(--line);min-width:0;min-height:126px}.field-title{font-weight:900;white-space:nowrap}.field-range{justify-self:end;color:var(--muted);font-size:.86rem;font-weight:800}.input-grid input{grid-column:1/-1;width:100%;height:54px;border:1px solid var(--line);border-radius:15px;background:var(--surface);color:var(--ink);font-size:20px;font-weight:900;padding:8px 12px}.input-helper{color:var(--muted);margin:14px 0 0}.result-panel{padding:22px;background:var(--card-grad);display:grid;grid-template-rows:auto auto auto auto 1fr auto;gap:13px;align-content:start;min-height:100%}.result-panel .label{color:var(--muted);font-weight:900}.result-panel strong[data-result-score]{font-family:Sora,"Space Grotesk",sans-serif;font-size:clamp(3rem,5.2vw,4.25rem);line-height:.92;color:var(--primary);letter-spacing:-.07em}.result-panel p{margin:0}.confidence-badge{border-left:4px solid var(--teal);background:rgba(42,157,143,.1);padding:9px 10px;border-radius:13px;font-size:.86rem;line-height:1.42}.validation-message{background:rgba(231,111,81,.12);border:1px solid rgba(231,111,81,.34);border-radius:14px;padding:10px;color:#8a2f1d}.result-panel ul{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:7px;padding:0;margin:0;font-size:.86rem;list-style:none}.result-panel ul li{display:grid;gap:2px;padding:7px;border-radius:12px;background:color-mix(in srgb,var(--surface) 72%,transparent);border:1px solid var(--line)}.result-panel ul li span{color:var(--muted);font-weight:800}.result-panel ul li strong{font-size:.96rem;color:var(--primary)}.result-panel .microcopy{font-size:.77rem;line-height:1.38;margin-top:0}.score-dashboard-visual{align-self:stretch}.calculator-hero .score-dashboard-visual{min-height:100%}.dashboard-top{display:flex;justify-content:space-between;gap:12px;align-items:center;min-width:0}.dashboard-top b{min-width:0;overflow-wrap:anywhere;text-align:right}.dashboard-score{display:grid;grid-template-columns:1fr auto;gap:4px 14px;align-items:end;margin:18px 0}.dashboard-score strong{font-size:5rem;color:var(--primary);line-height:.9}.dashboard-score em{grid-column:1/-1;color:var(--muted);font-style:normal;font-weight:800}.score-band-strip{margin:18px 0}.band-track{height:46px;display:flex;position:relative;border-radius:999px;overflow:hidden;background:var(--surface);border:1px solid var(--line);box-shadow:inset 0 0 0 3px rgba(255,255,255,.65)}.band{height:100%;display:grid;place-items:center;background:var(--band);color:#fff;font-weight:900;min-width:34px}.band:first-child{border-radius:999px 0 0 999px}.band:nth-last-child(2){border-radius:0 999px 999px 0}.band-marker{position:absolute;top:4px;transform:translateX(-50%);background:var(--ink);color:#fff;border-radius:999px;padding:3px 8px;font-size:.72rem;font-weight:900;white-space:nowrap}.band-marker:after{display:none}.band-legend{display:flex;gap:8px;flex-wrap:wrap;margin-top:14px}.band-legend span{font-size:.82rem;padding:6px 9px}.band-legend i{display:inline-block;width:10px;height:10px;border-radius:50%;margin-right:5px}.target-strip{display:grid;grid-template-columns:repeat(3,1fr);gap:12px;margin-top:16px}.target-card{border:1px solid var(--line);border-radius:18px;padding:14px;background:var(--surface)}.target-card span{color:var(--muted);font-weight:900}.target-card strong{display:block;font-size:2rem;color:var(--primary);line-height:1}.target-card p,.target-card em{margin:2px 0;color:var(--muted);font-style:normal}.visual-score-section,.weight-section{background:color-mix(in srgb,var(--surface) 42%,transparent);border-radius:28px}.weight-chart{padding:22px}.weight-row{display:grid;grid-template-columns:1fr auto;gap:8px;align-items:center;margin:0 0 16px}.weight-row span{display:block;color:var(--muted);font-size:.92rem}.weight-row em{font-style:normal;font-weight:900;color:var(--primary)}.weight-row b{grid-column:1/-1;height:12px;border-radius:999px}.table-wrap{overflow:auto}.table-wrap table{width:100%;border-collapse:collapse;min-width:620px}.table-wrap th,.table-wrap td{padding:14px;border-bottom:1px solid var(--line);text-align:left}.structure-grid{grid-template-columns:repeat(2,minmax(0,1fr))}.structure-grid div{background:var(--surface);border:1px solid var(--line);border-left:6px solid var(--teal);border-radius:18px;padding:18px}.structure-grid span{display:block;color:var(--muted)}.visual-guidance{grid-template-columns:repeat(4,minmax(0,1fr))}.visual-guidance div{background:var(--surface);border:1px solid var(--line);border-top:6px solid var(--accent);border-radius:18px;padding:20px}.visual-guidance span{display:block;width:38px;height:38px;border-radius:14px;background:var(--accent);opacity:.18}.visual-guidance em{display:block;color:var(--primary);font-style:normal;font-weight:900}.faq{background:color-mix(in srgb,var(--surface-alt) 72%,transparent);border-radius:28px}.faq details{padding:18px 20px;margin:12px 0}.faq summary{font-weight:900;cursor:pointer}.links{display:flex;gap:12px;flex-wrap:wrap;align-items:center}.site-footer{border-top:1px solid var(--line);border-bottom:0;margin-top:40px}.site-footer p{max-width:900px;color:var(--muted)}@media (max-width:980px){.home-system,.calculator-hero,.hub-hero,.two-col{grid-template-columns:1fr}.subject-grid-balanced{grid-template-columns:repeat(2,minmax(0,1fr))}.featured-subject-row .subject-card:after{position:static;display:inline-flex;width:max-content;margin-top:12px}.popular-paths{grid-template-columns:1fr 1fr}.hero,.section{padding-left:18px;padding-right:18px}.calculator-workspace{padding-top:18px}.score-dashboard-visual{order:2}}@media (max-width:640px){.score-dashboard-visual{padding:16px;max-width:100%;overflow:hidden}.dashboard-top{align-items:flex-start;display:grid;grid-template-columns:1fr;gap:4px}.dashboard-top b{text-align:left;max-width:100%;white-space:normal}.dashboard-score{grid-template-columns:1fr;gap:4px}.dashboard-score strong{font-size:3.2rem}.score-band-strip,.band-track,.band-legend{max-width:100%;min-width:0}.band-track{height:38px}.band{min-width:0;font-size:.72rem}.band-marker{font-size:.64rem;max-width:42px;overflow:hidden;text-overflow:ellipsis}.band-legend{display:grid;grid-template-columns:1fr 1fr;gap:6px}.band-legend span{font-size:.72rem;padding:5px 7px;min-width:0;overflow-wrap:anywhere}.subject-grid-balanced{grid-template-columns:1fr}.site-header{position:static;align-items:flex-start;flex-direction:column}.brand span:last-child{font-size:.98rem}nav{gap:10px}nav a{min-height:38px}.home-system{margin:12px 10px 0;padding:22px;border-radius:26px}.hero,.section{padding-top:50px;padding-bottom:50px}.home-system.hero{padding:22px}.calculator-hero,.hub-hero,.home-system{overflow:hidden}.eyebrow{display:block;max-width:100%;overflow-wrap:anywhere;word-break:normal}.trust-row,.cta-row{max-width:100%;min-width:0}.trust-row span{max-width:100%;overflow-wrap:anywhere}.popular-paths,.input-grid,.target-strip,.structure-grid,.visual-guidance{grid-template-columns:1fr}.popular-paths{gap:10px}.cta-row{flex-direction:column}.button{width:100%;min-height:50px;white-space:normal;text-align:center}.preview-score{font-size:3.4rem}.calculator-card,.result-panel,.preview-card,.note{padding:18px}.input-grid label{grid-template-columns:1fr auto;padding:14px}.field-title{font-size:16px}.field-range{font-size:13px}.input-grid input{height:50px;font-size:18px}.result-panel strong[data-result-score],.dashboard-score strong{font-size:3.2rem}.band-track{height:40px}.band b{font-size:.78rem}.table-wrap table{min-width:560px}h1{font-size:clamp(2.3rem,13vw,3.4rem)}h2{font-size:clamp(1.75rem,9vw,2.45rem)}body{font-size:16px}}
/* hard mobile overflow guard for calculator hero preview */
@media (max-width:640px){.calculator-hero{display:flex!important;flex-direction:column!important;align-items:stretch!important;gap:22px;width:auto!important;max-width:100%!important;margin-left:0!important;margin-right:0!important}.calculator-hero>*{width:100%!important;max-width:100%!important;min-width:0!important}.calculator-hero .score-dashboard-visual,.calculator-hero .mini-score-preview{width:100%!important;max-width:100%!important;min-width:0!important}.calculator-hero .hero-copy{max-width:100%;overflow-wrap:anywhere}.calculator-hero .eyebrow{font-size:.7rem;line-height:1.35;letter-spacing:.08em}.calculator-hero .trust-row{display:grid;grid-template-columns:1fr 1fr;gap:8px}.calculator-hero .trust-row span{display:block;text-align:center;padding:7px 8px}.calculator-hero .score-band-strip{overflow:hidden}.calculator-hero .band-track{width:100%;max-width:100%}.calculator-hero .band-legend{grid-template-columns:1fr;display:grid}.calculator-hero .band-legend span{display:block}.calculator-hero .dashboard-score strong{font-size:3rem}.calculator-hero .dashboard-top b{font-size:1.05rem}}
@media (max-width:420px){.hero,.section{padding-left:14px!important;padding-right:14px!important}.calculator-hero{padding-left:14px!important;padding-right:14px!important}.calculator-hero .trust-row{grid-template-columns:1fr}.calculator-hero .score-dashboard-visual{padding:14px!important}.calculator-hero .band b{font-size:.68rem}.calculator-hero .band-marker{display:none}}
.theme-toggle{border:1px solid var(--line);background:var(--surface);color:var(--ink);border-radius:999px;padding:8px 12px;display:inline-flex;gap:7px;align-items:center;font-weight:900;cursor:pointer;min-height:40px}.theme-toggle em{font-style:normal;font-size:.78rem}
/* v5 cohesion pass: make follow-up modules feel like one continuous calculator surface */
html[data-theme=dark] body{background:radial-gradient(circle at 12% -8%,rgba(59,130,246,.16),transparent 34%),radial-gradient(circle at 92% 0,rgba(94,234,212,.13),transparent 30%),linear-gradient(180deg,#0b1220 0,#0f172a 44%,#111827 100%)}
html[data-theme=light] body{background:radial-gradient(circle at 12% -8%,rgba(244,162,97,.34),transparent 34%),radial-gradient(circle at 92% 0,rgba(42,157,143,.18),transparent 30%),linear-gradient(180deg,#fbf8f1 0,#f6f3ec 44%,#f8fafc 100%)}
@media (prefers-color-scheme:dark){:root:not([data-theme=light]) body{background:radial-gradient(circle at 12% -8%,rgba(59,130,246,.16),transparent 34%),radial-gradient(circle at 92% 0,rgba(94,234,212,.13),transparent 30%),linear-gradient(180deg,#0b1220 0,#0f172a 44%,#111827 100%)}}
.v5-apush-followup{padding-top:10px;margin-top:-22px}.v5-followup-shell{background:color-mix(in srgb,var(--surface) 90%,transparent);border:1px solid var(--line);border-radius:32px;box-shadow:var(--shadow);padding:clamp(18px,3.2vw,34px);position:relative;overflow:hidden}.v5-followup-shell:before{content:"";position:absolute;inset:0 0 auto 0;height:5px;background:linear-gradient(90deg,var(--primary),var(--teal),var(--amber));opacity:.82}.v5-followup-heading{max-width:900px;margin:0 0 18px;display:grid;grid-template-columns:minmax(220px,330px) minmax(0,1fr);column-gap:clamp(18px,4vw,42px);row-gap:8px;align-items:end;padding:10px 0 18px;border-bottom:1px solid var(--line);text-align:left}.v5-followup-heading .eyebrow{grid-column:1/-1;font-size:.76rem;letter-spacing:.14em}.v5-followup-heading .eyebrow,.v5-followup-heading h2,.v5-followup-heading p{margin:0}.v5-followup-heading h2{max-width:none;font-size:clamp(2rem,4.2vw,3.3rem);line-height:.98;letter-spacing:-.04em}.v5-followup-heading p{color:var(--muted);max-width:58ch;align-self:center}.v5-followup-grid{display:grid;grid-template-columns:1fr;gap:16px}.v5-followup-primary{min-width:0}.v5-followup-secondary{min-width:0}.study-plan-panel{background:color-mix(in srgb,var(--surface) 97%,transparent);border:1px solid var(--line);border-radius:24px;box-shadow:0 14px 36px rgba(20,32,51,.07);padding:clamp(18px,2.6vw,28px)}.study-plan-panel h2{font-size:clamp(1.45rem,2.6vw,2.1rem)}.study-plan-head{display:grid;gap:6px;margin-bottom:18px}.study-plan-head p:last-child{margin:0;color:var(--muted)}.study-plan-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:14px;margin-bottom:16px}.study-insight,.diagnostics-block,.gain-options,.timeline-card{background:var(--surface-alt);border:1px solid var(--line);border-radius:18px;padding:16px}.study-insight span{display:block;color:var(--muted);font-weight:900;font-size:.82rem;text-transform:uppercase;letter-spacing:.08em}.study-insight strong{display:block;margin:5px 0;font-family:Sora,"Space Grotesk",sans-serif;font-size:1.2rem;line-height:1.1;color:var(--primary)}.diagnostics-block,.gain-options{margin-top:14px}.diagnostics-block h3,.gain-options h3{margin-top:0}.diagnostic-row{display:grid;grid-template-columns:minmax(160px,1fr) minmax(120px,.8fr) auto;gap:12px;align-items:center;padding:12px 0;border-top:1px solid var(--line)}.diagnostic-row:first-child{border-top:0}.diagnostic-row strong{display:block}.diagnostic-row span{display:block;color:var(--muted);font-size:.88rem}.diagnostic-row em{font-style:normal;font-weight:900;color:var(--primary)}.diagnostic-track{height:10px;border-radius:999px;background:color-mix(in srgb,var(--line) 65%,transparent);overflow:hidden}.diagnostic-track i{display:block;height:100%;border-radius:999px;background:linear-gradient(90deg,var(--teal),var(--primary))}.gain-options ul{display:grid;gap:10px;margin:0;padding:0;list-style:none}.gain-options li{display:grid;gap:3px;padding-left:14px;border-left:4px solid var(--amber)}.gain-options li span{color:var(--muted)}.timeline-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:12px;margin-top:14px}.timeline-card span{font-weight:900;color:var(--teal);font-size:.82rem;text-transform:uppercase}.timeline-card h4{margin:4px 0 8px}.timeline-card ul{margin:0;padding-left:18px;color:var(--muted)}.reference-accordions.section{padding:16px;margin:0;max-width:none;background:color-mix(in srgb,var(--surface-alt) 68%,var(--surface));border:1px solid var(--line);border-radius:22px;box-shadow:none}.reference-accordions .section-heading{margin:0 0 10px;display:grid;grid-template-columns:minmax(200px,.42fr) minmax(0,1fr);gap:10px 20px;align-items:end;text-align:left}.reference-accordions .section-heading .eyebrow{grid-column:1/-1;margin:0;color:var(--teal)}.reference-accordions .section-heading h2{font-size:clamp(1.05rem,1.8vw,1.35rem);line-height:1.15;margin:0}.reference-accordions .section-heading p{color:var(--muted);font-size:.92rem;margin:0;max-width:76ch}.reference-accordions details{box-shadow:none;background:color-mix(in srgb,var(--surface) 78%,transparent);border:1px solid var(--line);border-radius:14px;margin:8px 0;padding:11px 13px}.reference-accordions summary{font-weight:900;cursor:pointer;color:var(--ink);font-size:.95rem}.reference-accordions details[open]{background:var(--surface);border-color:color-mix(in srgb,var(--teal) 30%,var(--line))}.reference-accordions .table-wrap{box-shadow:none;background:var(--surface);border-radius:12px;margin-top:10px;overflow-x:auto;-webkit-overflow-scrolling:touch}.reference-accordions table{width:100%;min-width:720px;border-collapse:collapse}.reference-accordions th,.reference-accordions td{border-bottom:1px solid var(--line);padding:9px 10px;text-align:left;white-space:normal;vertical-align:top}.reference-accordions th{color:var(--muted);font-size:.78rem;text-transform:uppercase;letter-spacing:.05em}.reference-accordions td:last-child{min-width:260px}.reference-accordions tr:last-child td{border-bottom:0}.note-inline{color:var(--muted);background:color-mix(in srgb,var(--teal) 10%,transparent);border:1px solid color-mix(in srgb,var(--teal) 28%,var(--line));border-radius:14px;padding:10px 12px}
html[data-theme=dark] .study-plan-panel,html[data-theme=dark] .v5-followup-shell{background:color-mix(in srgb,var(--surface) 88%,#020617);box-shadow:0 24px 70px rgba(0,0,0,.34)}
html[data-theme=dark] .reference-accordions.section{background:color-mix(in srgb,var(--surface-alt) 78%,#020617)}
html[data-theme=dark] .study-insight,html[data-theme=dark] .diagnostics-block,html[data-theme=dark] .gain-options,html[data-theme=dark] .timeline-card,html[data-theme=dark] .reference-accordions details{background:color-mix(in srgb,var(--surface-alt) 84%,#020617)}
html[data-theme=dark] .reference-accordions details[open],html[data-theme=dark] .reference-accordions .table-wrap{background:#0f172a}
@media(max-width:980px){.v5-followup-heading{grid-template-columns:1fr}.v5-followup-heading p{grid-column:1}.reference-accordions .section-heading{grid-template-columns:1fr}.timeline-grid{grid-template-columns:1fr}.study-plan-grid{grid-template-columns:1fr}}
@media(max-width:760px){.calculator-card{grid-template-columns:1fr}.calculator-card .card-kicker,.calculator-card .input-grid,.calculator-card .input-helper,.calculator-card .result-panel{grid-column:1;grid-row:auto}.result-panel{gap:9px;padding:18px}.result-panel ul{grid-template-columns:repeat(3,minmax(0,1fr))}.result-panel strong[data-result-score]{font-size:3.2rem}.input-grid label{min-height:auto}.input-grid{gap:12px;margin-top:12px}}
@media(max-width:560px){.diagnostic-row{grid-template-columns:1fr}.study-insight,.timeline-card,.gain-options,.diagnostics-block{padding:13px}.v5-followup-shell{border-radius:24px;padding:18px}.reference-accordions table{min-width:640px}}
/* mini-score-preview responsive — v4 dead CSS removed in QA cleanup */
.mini-score-preview .target-strip{display:none}.mini-score-preview{padding:18px}.mini-score-preview .dashboard-top{align-items:flex-start;gap:8px}.mini-score-preview .dashboard-score{gap:8px}.mini-score-preview .dashboard-score strong{font-size:clamp(1.95rem,4.3vw,2.8rem);line-height:.92}.mini-score-preview .dashboard-score em{font-size:.82rem;line-height:1.2}.mini-score-preview .band-legend{font-size:.72rem;gap:6px;flex-wrap:wrap}.mini-score-preview .band-marker{font-size:.72rem}
/* v6 hub and SEO hierarchy polish */
.seo-support-grid,.related-grid,.hub-link-grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}.seo-support article,.related-card,.hub-link-lane{background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:18px;box-shadow:0 14px 34px rgba(20,32,51,.07)}.seo-support article span,.related-card span{display:block;color:var(--muted);font-size:.78rem;font-weight:900;text-transform:uppercase;letter-spacing:.08em}.seo-support article p,.related-card p{color:var(--muted);margin:8px 0 0}.related-card{display:grid;align-content:start;text-decoration:none;color:var(--ink);min-height:150px}.related-card strong{line-height:1.2}.related-card:hover,.hub-link-lane a:hover{border-color:color-mix(in srgb,var(--primary) 34%,var(--line));transform:translateY(-2px);box-shadow:0 22px 52px rgba(20,32,51,.12)}.hub-card{background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 10%,var(--surface)),color-mix(in srgb,var(--teal) 8%,var(--surface)))}.hub-link-lane h3{margin-top:0}.hub-link-lane div{display:grid;gap:8px}.hub-link-lane a{display:grid;gap:3px;text-decoration:none;background:var(--surface-alt);border:1px solid var(--line);border-radius:14px;padding:10px;color:var(--ink);transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}.hub-link-lane a span{color:var(--muted);font-size:.82rem}.apush-seo-support{background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 5%,var(--surface)),color-mix(in srgb,var(--amber) 5%,var(--surface)))}html[data-theme=dark] .seo-support article,html[data-theme=dark] .related-card,html[data-theme=dark] .hub-link-lane{background:color-mix(in srgb,var(--surface) 90%,#020617);box-shadow:0 18px 44px rgba(0,0,0,.25)}html[data-theme=dark] .hub-card,html[data-theme=dark] .apush-seo-support{background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 11%,#0f172a),color-mix(in srgb,var(--teal) 8%,#111827))}.subject-showcase{display:grid;grid-template-columns:minmax(260px,.82fr) minmax(320px,1.18fr);gap:18px;align-items:stretch;margin-bottom:18px}.subject-showcase-copy{background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 10%,var(--surface)),color-mix(in srgb,var(--teal) 9%,var(--surface)));border:1px solid color-mix(in srgb,var(--primary) 18%,var(--line));border-radius:var(--radius);padding:22px;box-shadow:0 18px 44px rgba(20,32,51,.08)}.subject-showcase-copy h3{margin:6px 0 8px;font-size:clamp(1.25rem,2.2vw,1.75rem);line-height:1.12}.subject-showcase-copy p:last-child{margin-bottom:0;color:var(--muted)}.subject-showcase .subject-card{min-height:100%;border-radius:28px}.subject-card p,.matrix-card p,.mini-hub-card p{color:var(--muted);margin:8px 0 10px}.subject-card,.matrix-card,.mini-hub-card{transition:transform .18s ease,border-color .18s ease,box-shadow .18s ease}.subject-card:hover,.matrix-card:hover,.mini-hub-card:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--primary) 34%,var(--line));box-shadow:0 22px 52px rgba(20,32,51,.12)}.mini-hub-card{display:grid;grid-template-rows:1fr auto;gap:12px;min-height:205px}.mini-hub-card h3,.matrix-group h3{margin-top:0}.mini-hub-links{display:flex;gap:8px;flex-wrap:wrap}.mini-hub-links a{display:inline-flex;align-items:center;border:1px solid var(--line);border-radius:999px;background:var(--surface-alt);padding:7px 10px;text-decoration:none;font-weight:900}.hub-directory .matrix-card{display:grid;align-content:start}.hub-directory .matrix-card p{min-height:3.2em}.home-system .popular-paths{align-items:stretch}.home-system .popular-paths>div{align-self:center}html[data-theme=dark] .subject-showcase-copy{background:linear-gradient(135deg,color-mix(in srgb,var(--primary) 13%,#0f172a),color-mix(in srgb,var(--teal) 10%,#111827));box-shadow:0 20px 56px rgba(0,0,0,.28)}html[data-theme=dark] .subject-card.featured,html[data-theme=dark] .matrix-card.featured{background:linear-gradient(135deg,color-mix(in srgb,var(--amber) 14%,var(--surface)),color-mix(in srgb,var(--teal) 8%,var(--surface)));border-color:color-mix(in srgb,var(--amber) 34%,var(--line))}
@media(max-width:980px){.seo-support-grid,.related-grid,.hub-link-grid{grid-template-columns:1fr 1fr}.subject-showcase{grid-template-columns:1fr}.mini-hub-card{min-height:auto}.hub-directory .matrix-card p{min-height:0}.popular-paths{grid-template-columns:1fr 1fr!important}.popular-paths>div{grid-column:1/-1}}
@media(max-width:640px){.seo-support-grid,.related-grid,.hub-link-grid{grid-template-columns:1fr}.subject-grid-balanced,.matrix-grid,.mini-hub-grid{grid-template-columns:1fr!important}.popular-paths{grid-template-columns:1fr!important}.subject-showcase-copy{padding:18px}.subject-card,.matrix-card,.mini-hub-card{padding:18px}.home-hero .preview-score,.hub-hero .preview-score{font-size:3rem}}
/* v7 layout repair: priority cards and grouped subject finder */
.subject-finder-summary{max-width:820px}
.priority-subjects{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:14px;align-items:stretch}
.priority-card{display:grid;gap:6px;align-content:start;min-height:150px;padding:18px;text-decoration:none;color:var(--ink);background:color-mix(in srgb,var(--surface) 94%,transparent);border:1px solid var(--line);border-radius:var(--radius);box-shadow:0 14px 34px rgba(20,32,51,.07)}
.priority-card span{display:inline-flex;width:max-content;border-radius:999px;background:rgba(42,157,143,.12);color:var(--teal);padding:4px 10px;font-weight:900;font-size:.82rem}
.priority-card strong{font-size:1.03rem;line-height:1.18}.priority-card p{margin:0;color:var(--muted);font-size:.92rem;line-height:1.45}
.priority-card:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--primary) 34%,var(--line));box-shadow:0 22px 52px rgba(20,32,51,.12)}
.grouped-subject-finder{grid-template-columns:1fr!important;gap:28px!important}
.grouped-subject-finder .matrix-group{width:100%;min-width:0}
.grouped-subject-finder .matrix-grid{grid-template-columns:repeat(auto-fit,minmax(220px,1fr));align-items:stretch}
.mini-hub-grid{grid-template-columns:repeat(3,minmax(0,1fr))}
html[data-theme=dark] .priority-card{background:color-mix(in srgb,var(--surface) 90%,#020617);box-shadow:0 18px 44px rgba(0,0,0,.25)}
@media(max-width:980px){.priority-subjects{grid-template-columns:repeat(2,minmax(0,1fr))}.mini-hub-grid{grid-template-columns:1fr 1fr}.grouped-subject-finder .matrix-grid{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(max-width:640px){.priority-subjects,.mini-hub-grid,.grouped-subject-finder .matrix-grid{grid-template-columns:1fr!important}.priority-card{min-height:auto}}

.target-score-list{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px;margin:0;padding:0;list-style:none}.target-score-list li{display:grid;gap:7px;background:var(--surface);border:1px solid var(--line);border-radius:20px;padding:18px;box-shadow:0 14px 34px rgba(20,32,51,.07)}.target-score-list strong{font-size:1.15rem}.target-score-list span{color:var(--muted)}.target-score-list em{font-style:normal;color:var(--teal);font-weight:900;font-size:.82rem;text-transform:uppercase;letter-spacing:.08em}.subject-method .seo-support-grid,.target-score-copy .target-score-list,.discovery-boost .related-grid{margin-top:12px}html[data-theme=dark] .target-score-list li{background:color-mix(in srgb,var(--surface) 90%,#020617);box-shadow:0 18px 44px rgba(0,0,0,.25)}@media(max-width:760px){.target-score-list{grid-template-columns:1fr}}
/* v7 hub-page layout repair */
.hub-hero{grid-template-columns:minmax(0,1.05fr) minmax(300px,.72fr);gap:24px;align-items:center;padding-top:clamp(34px,5vw,64px);padding-bottom:clamp(28px,4vw,52px)}
.hub-hero .hero-copy-block{max-width:780px}.hub-hero .hero-copy-block h1{max-width:11.5ch}.hub-hero .hero-copy-block p{max-width:68ch}
.hub-hero .hero-panel{align-self:center;min-height:auto}.hub-hero .hero-panel strong{font-size:clamp(2.7rem,5vw,4.6rem);line-height:.9}.hub-hero .hero-panel ul{margin-bottom:0}
.intro-strip{min-height:auto!important;padding:clamp(18px,2.4vw,28px)!important;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}.intro-strip p{margin:0;font-weight:900;letter-spacing:.08em;text-transform:uppercase}.intro-strip .pill-row{margin:0;justify-content:flex-end;gap:8px}.intro-strip .pill-row a{padding:8px 12px}
.hub-directory{padding-top:clamp(34px,4.4vw,56px);padding-bottom:clamp(34px,4.4vw,56px)}.hub-directory .section-heading{margin-bottom:22px}.hub-grid{display:grid!important;gap:28px!important}.hub-directory .matrix-group{padding-top:0;margin-top:0}.hub-directory .matrix-group+.matrix-group{margin-top:10px;padding-top:22px;border-top:1px solid var(--line)}
.hub-directory .matrix-group h3{margin:0 0 12px;font-size:clamp(1.12rem,2vw,1.45rem)}.hub-directory .matrix-grid{grid-template-columns:repeat(4,minmax(0,1fr))!important;gap:14px;align-items:stretch}.hub-directory .matrix-card{min-height:260px;padding:16px}.hub-directory .matrix-card p{min-height:0!important;font-size:.92rem;line-height:1.45}.hub-directory .matrix-card strong{font-size:1rem;line-height:1.18}.hub-directory .matrix-card span{max-width:max-content}.hub-directory .matrix-card small{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;font-size:.78rem;line-height:1.35}
#planner{padding-top:clamp(34px,4.4vw,56px)}#planner .target-strip{margin-top:18px}.seo-support{padding-top:clamp(34px,4.4vw,56px);padding-bottom:clamp(34px,4.4vw,56px)}.support-block{padding-top:clamp(34px,4.4vw,56px);padding-bottom:clamp(34px,4.4vw,56px)}
@media(max-width:1120px){.hub-directory .matrix-grid{grid-template-columns:repeat(3,minmax(0,1fr))!important}.hub-hero{grid-template-columns:1fr}.hub-hero .hero-copy-block h1{max-width:14ch}.hub-hero .hero-panel{max-width:520px}}
@media(max-width:760px){.hub-directory .matrix-grid{grid-template-columns:repeat(2,minmax(0,1fr))!important}.intro-strip{display:grid!important}.intro-strip .pill-row{justify-content:flex-start}.hub-directory .matrix-card{min-height:auto}.hub-hero .hero-copy-block h1{max-width:none}}
@media(max-width:520px){.hub-directory .matrix-grid{grid-template-columns:1fr!important}.hub-hero{padding-top:28px}.hub-hero .hero-panel strong{font-size:3rem}}

/* v8 preview readability: make action-card label/title/copy block-level so text does not visually concatenate */
.result-action-card span{display:block;color:var(--muted);font-weight:900;font-size:.82rem;text-transform:uppercase;letter-spacing:.08em}
.result-action-card strong{display:block;margin:5px 0;font-size:1.05rem;line-height:1.25}
.result-action-card p{margin:0;color:var(--muted);line-height:1.55}


`;

const buildMarker = resolveBuildMarker();
const measurementClient = buildMeasurementClientScript({ analytics: analyticsTags, buildMarker });
const appHeader = `import { buildStudyPlan, calculateScore } from '/src/scoreEngine.js';\n${measurementClient}`;
const appBody = `void 0
void 0
void 0
void 0
void 0
void 0
const bandColors={5:'#2A9D8F',4:'#4DAA57',3:'#E9C46A',2:'#F4A261',1:'#E76F51'};
function initThemeToggle(){const btn=document.querySelector('[data-theme-toggle]');const label=document.querySelector('[data-theme-label]');const icon=document.querySelector('[data-theme-icon]');const prefersDark=()=>window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)').matches;const stored=()=>{try{return localStorage.getItem('theme');}catch(e){return null;}};const save=(mode)=>{try{localStorage.setItem('theme',mode);}catch(e){}};const normalize=(mode)=>mode==='dark'||mode==='light'||mode==='system'?mode:'system';const resolved=(mode)=>normalize(mode)==='system'?(prefersDark()?'dark':'light'):normalize(mode);const apply=(mode)=>{const next=normalize(mode);const actual=resolved(next);document.documentElement.dataset.theme=actual;document.documentElement.dataset.themeMode=next;save(next);if(label)label.textContent=next==='system'?'System':next==='dark'?'Dark':'Light';if(icon)icon.textContent=next==='system'?'◐':next==='dark'?'☾':'☀';if(btn){const following=next==='system'?'light':next==='light'?'dark':'system';btn.setAttribute('aria-label','Theme: '+(next==='system'?'System':next==='dark'?'Dark':'Light')+'. Switch to '+(following==='system'?'system preference':following+' mode'));btn.setAttribute('aria-pressed',actual==='dark'?'true':'false');btn.setAttribute('data-theme-mode',next);}};let current=normalize(stored());if(btn&&!btn.dataset.themeBound){btn.addEventListener('click',(event)=>{event.preventDefault();const mode=normalize(document.documentElement.dataset.themeMode||current);current=mode==='system'?'light':mode==='light'?'dark':'system';apply(current);});btn.dataset.themeBound='true';}apply(current);const mq=window.matchMedia&&window.matchMedia('(prefers-color-scheme: dark)');const onSystemChange=()=>{if(normalize(document.documentElement.dataset.themeMode)==='system')apply('system');};if(mq){if(mq.addEventListener)mq.addEventListener('change',onSystemChange);else if(mq.addListener)mq.addListener(onSystemChange);}window.__apApplyTheme=apply;window.__apToggleTheme=()=>{const mode=normalize(document.documentElement.dataset.themeMode||current);current=mode==='system'?'light':mode==='light'?'dark':'system';apply(current);return false;};}
initThemeToggle();
function conversionRows(subject){return Object.entries(subject.cutoffs).map(([score,min])=>({apScore:Number(score),min:Number(min)})).sort((a,b)=>a.apScore-b.apScore).map((row,index,rows)=>({apScore:row.apScore,range:row.apScore===5?row.min+'+':row.min+'–'+(rows[index+1].min-1)}));}
function esc(value){return String(value).replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#039;');}
function renderScoreBandStrip(subject,currentComposite){const max=subject.displayMaxComposite??subject.sections.reduce((sum,section)=>sum+section.max*section.weight,0);const rows=conversionRows(subject).slice().reverse();const marker=currentComposite==null?'':'<span class="band-marker" style="left:'+Math.max(0,Math.min(100,(currentComposite/max)*100)).toFixed(1)+'%">You</span>';return '<div class="band-track">'+rows.map(row=>{const start=row.apScore===1?0:subject.cutoffs[row.apScore];const end=row.apScore===5?max:subject.cutoffs[row.apScore+1]-1;const width=Math.max(7,((end-start+1)/max)*100);return '<span class="band band-'+row.apScore+'" style="width:'+width.toFixed(1)+'%;--band:'+bandColors[row.apScore]+'"><b>'+row.apScore+'</b></span>';}).join('')+marker+'</div><div class="band-legend">'+rows.map(row=>'<span><i style="background:'+bandColors[row.apScore]+'"></i>AP '+row.apScore+': '+row.range+'</span>').join('')+'</div>';}
function renderTargetStrip(result){return [3,4,5].map(target=>{const gap=result.needed[target];const ready=gap===0?'In range':gap<=8?'Near cutoff':'Build buffer';return '<div class="target-card target-'+target+'"><span>Target '+target+'</span><strong>'+(gap===0?'0':gap)+'</strong><p>'+(gap===0?'estimated gap':'composite pts away')+'</p><em>'+ready+'</em></div>';}).join('');}
function syncDashboard(root,subject,result){const doc=root.ownerDocument;const dashboards=[...doc.querySelectorAll('[data-score-dashboard], [data-apush-dashboard]')];for(const dashboard of dashboards){const score=dashboard.querySelector('[data-dashboard-score]');const composite=dashboard.querySelector('[data-dashboard-composite]');const band=dashboard.querySelector('[data-score-band-strip]');const targets=dashboard.querySelector('[data-target-strip]');if(score)score.textContent=result.predictedScore;if(composite)composite.textContent=result.composite+'/'+result.maxComposite+' composite';if(band)band.innerHTML=renderScoreBandStrip(subject,result.composite);if(targets)targets.innerHTML=renderTargetStrip(result);}}
function renderDiagnostics(plan){return plan.diagnostics.map(item=>'<div class="diagnostic-row" data-diagnostic-row="'+item.key+'"><div><strong>'+esc(item.label)+'</strong><span>'+item.accuracyPct+'% accuracy · '+item.weightedLost.toFixed(1)+' weighted points available</span></div><div class="diagnostic-track"><i data-diagnostic-bar="'+item.key+'" style="width:'+Math.max(4,Math.min(100,item.accuracyPct))+'%"></i></div><em data-diagnostic-value="'+item.key+'">'+item.weightedEarned.toFixed(1)+'/'+item.weightedMax.toFixed(1)+'</em></div>').join('');}
function renderGains(plan){return plan.gainOptions.map(option=>'<li><strong>'+esc(option.label)+'</strong><span>'+esc(option.description)+'</span></li>').join('');}
function renderTimelines(plan){return plan.timelines.map(t=>'<article class="timeline-card" data-study-timeline="'+t.weeks+'"><span>'+t.weeks+' weeks</span><h4>'+esc(t.title)+'</h4><ul>'+t.actions.map(action=>'<li>'+esc(action)+'</li>').join('')+'</ul></article>').join('');}
function syncStudyPlan(root,subject,values){const doc=root.ownerDocument||document;const panels=[...doc.querySelectorAll('[data-study-plan]')].filter(panel=>{const owner=panel.closest('[data-subject]');return !owner||owner===root||owner.dataset.subject===root.dataset.subject;});for(const panel of panels){const plan=buildStudyPlan(subject.slug,values);const status=panel.querySelector('[data-study-status]');const gap=panel.querySelector('[data-study-gap]');const gapCopy=panel.querySelector('[data-study-gap-copy]');const focusTitle=panel.querySelector('[data-study-focus-title]');const focus=panel.querySelector('[data-study-focus]');const diagnostics=panel.querySelector('[data-study-diagnostics]');const gains=panel.querySelector('[data-study-gains]');const timelines=panel.querySelector('[data-study-timelines]');if(status)status.textContent=plan.status;if(gap)gap.textContent=plan.targetLabel;if(gapCopy)gapCopy.textContent=plan.gapText;if(focusTitle)focusTitle.textContent=plan.weakest.label;if(focus)focus.textContent=plan.focus;if(diagnostics)diagnostics.innerHTML=renderDiagnostics(plan);if(gains)gains.innerHTML=renderGains(plan);if(timelines)timelines.innerHTML=renderTimelines(plan);}}
function initCalculator(root){
  if(root.setAttribute)root.setAttribute('data-shipsite-manual-tasks','');
  const subject=JSON.parse(root.dataset.subject);
  const inputs=[...root.querySelectorAll('input')];
  const score=root.querySelector('[data-result-score]');
  const composite=root.querySelector('[data-result-composite]');
  const needed=root.querySelector('[data-result-needed]');
  const explanation=root.querySelector('[data-result-explanation]');
  const validation=root.querySelector('[data-validation-message]');
  let adjustments=[];
  let invalidCount=0;
  let taskInFlight=false;
  let taskStartedAt=0;
  let lastCompletedSignature='';
  let completeTimer=null;
  function currentSignature(){return inputs.map(input=>input.value).join('|');}
  function clearCompleteTimer(){if(completeTimer!=null){clearTimeout(completeTimer);completeTimer=null;}}
  function emitTaskComplete(signature,useBeacon){
    clearCompleteTimer();
    if(!taskInFlight||!signature||signature!==currentSignature()||signature===lastCompletedSignature){taskInFlight=false;return;}
    taskInFlight=false;
    lastCompletedSignature=signature;
    const ms=Math.max(0,Date.now()-taskStartedAt);
    trackEvent('task_complete',{subject:subject.slug,lane:'device',ms},useBeacon?{beacon:true}:{});
  }
  function setValidation(message){if(!validation)return;if(message){validation.hidden=false;validation.textContent=message;}else{validation.hidden=true;validation.textContent='';}}
  function label(input){return input.closest('label').querySelector('.field-title')?.textContent.trim()||input.previousElementSibling.textContent.trim();}
  function normalize(input){const max=Number(input.dataset.max);const raw=input.value;if(raw==='')return '';const value=Number(raw);if(!Number.isFinite(value)){invalidCount+=1;setValidation('Please enter a valid number for '+label(input)+'.');input.value='';return '';}const clamped=Math.min(Math.max(Math.round(value),0),max);if(String(clamped)!==raw){input.value=String(clamped);adjustments.push(label(input)+' was adjusted to '+clamped);}return input.value;}
  function update(fromUser){
    adjustments=[];
    invalidCount=0;
    const values=Object.fromEntries(inputs.map(input=>[input.dataset.key,normalize(input)]));
    const hasAny=inputs.some(input=>input.value!=='');
    if(invalidCount>0&&fromUser){
      clearCompleteTimer();
      if(!taskInFlight){taskInFlight=true;taskStartedAt=Date.now();trackEvent('task_start',{subject:subject.slug,lane:'device'});}
      taskInFlight=false;
      trackEvent('task_error',{subject:subject.slug,reason:'invalid_number'});
    }
    if(!hasAny){
      clearCompleteTimer();
      taskInFlight=false;
      lastCompletedSignature='';
      score.textContent='Enter scores';
      composite.textContent='Estimated Composite Score will appear here.';
      if(explanation)explanation.textContent='Add your raw points to see the score band, weakest section, and study gap.';
      needed.innerHTML='';
      setValidation(invalidCount===0?'':validation?validation.textContent:'');
      syncDashboard(root,subject,calculateScore(subject.slug,{}));
      syncStudyPlan(root,subject,{});
      return;
    }
    try{
      const result=calculateScore(subject.slug,values);
      const plan=buildStudyPlan(subject.slug,values);
      score.textContent=result.predictedScore;
      composite.textContent='Estimated Composite Score: '+result.composite+' / '+result.maxComposite;
      if(explanation)explanation.textContent='Next target: '+plan.targetLabel+' · Need '+plan.gapText.replace(/^Your next target is AP \d+\. /,'')+' Best next focus: '+plan.weakest.label+'.';
      needed.innerHTML=[3,4,5].map(target=>'<li><span>AP '+target+'</span><strong>'+result.needed[target]+'</strong></li>').join('');
      setValidation(adjustments.length?adjustments.join('; '):'');
      syncDashboard(root,subject,result);
      syncStudyPlan(root,subject,values);
      if(fromUser&&invalidCount===0){
        const signature=currentSignature();
        if(!taskInFlight&&signature!==lastCompletedSignature){
          taskInFlight=true;
          taskStartedAt=Date.now();
          trackEvent('task_start',{subject:subject.slug,lane:'device'});
        }
        if(taskInFlight){
          clearCompleteTimer();
          if(signature===lastCompletedSignature){
            taskInFlight=false;
          }else{
            completeTimer=setTimeout(()=>emitTaskComplete(signature,false),180);
          }
        }
      }
    }catch(err){
      if(fromUser){
        clearCompleteTimer();
        if(!taskInFlight){taskInFlight=true;taskStartedAt=Date.now();trackEvent('task_start',{subject:subject.slug,lane:'device'});}
        taskInFlight=false;
        trackEvent('task_error',{subject:subject.slug,reason:'calculation_failed'});
      }
      throw err;
    }
  }
  inputs.forEach(input=>{input.addEventListener('input',()=>update(true));input.addEventListener('change',()=>update(true));});
  update(false);
  requestAnimationFrame(()=>update(false));
  setTimeout(()=>update(false),0);
  window.addEventListener('pageshow',()=>update(false));
  window.addEventListener('pagehide',()=>{if(taskInFlight){emitTaskComplete(currentSignature(),true);}});
}
if(typeof window!=='undefined'&&typeof document!=='undefined'&&!window.__apSkipAutoInit){initAnalytics();}
document.querySelectorAll('[data-calculator]').forEach(initCalculator);
`;

const app = `${appHeader}\n${appBody}`;
const plausibleOrigin = new URL(analyticsTags.plausible.src).origin;
const measurementScriptHosts = [
  'https://www.googletagmanager.com',
  'https://*.googletagmanager.com',
  'https://www.google.com',
  'https://www.clarity.ms',
  'https://*.clarity.ms',
  'https://cloudflareinsights.com',
  'https://static.cloudflareinsights.com',
  plausibleOrigin
];
const measurementConnectHosts = [
  'https://www.google-analytics.com',
  'https://*.google-analytics.com',
  'https://*.analytics.google.com',
  'https://*.googletagmanager.com',
  'https://www.google.com',
  'https://www.clarity.ms',
  'https://*.clarity.ms',
  'https://cloudflareinsights.com',
  'https://static.cloudflareinsights.com',
  plausibleOrigin
];
const cspHeader = `default-src 'self'; script-src 'self' ${measurementScriptHosts.join(' ')}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self' data:; connect-src 'self' ${measurementConnectHosts.join(' ')}; base-uri 'self'; form-action 'self'; frame-ancestors 'none'; upgrade-insecure-requests`;
await rm(dist, { recursive: true, force: true });
const pages = sitePages({ buildMarker });
for (const page of pages) {
  const target = join(dist, page.path);
  await mkdir(dirname(target), { recursive: true });
  await writeFile(target, page.html);
}
await mkdir(join(dist, 'assets'), { recursive: true });
await mkdir(join(dist, 'src'), { recursive: true });
await writeFile(join(dist, 'assets/styles.css'), styles);
await writeFile(join(dist, 'assets/app.js'), app);
await writeFile(join(dist, 'src/scoreEngine.js'), await readFile(join(root, 'src/scoreEngine.js'), 'utf8'));
await writeFile(join(dist, 'robots.txt'), `User-agent: *\nAllow: /\nSitemap: ${siteOrigin}/sitemap.xml\n`);
await writeFile(join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${pages.filter((page) => page.path.endsWith('index.html') || page.path.endsWith('.html')).map((page) => `  <url><loc>${siteOrigin}/${page.path.replace(/index\.html$/, '')}</loc></url>`).join('\n')}\n</urlset>\n`);
await writeFile(join(dist, '_headers'), `/*
  Strict-Transport-Security: max-age=31536000; includeSubDomains; preload
  X-Content-Type-Options: nosniff
  X-Frame-Options: DENY
  Referrer-Policy: strict-origin-when-cross-origin
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), usb=(), bluetooth=()
  Content-Security-Policy: ${cspHeader}

/assets/*
  Cache-Control: public, max-age=31536000, immutable

/src/*
  Cache-Control: public, max-age=31536000, immutable

/*.html
  Cache-Control: public, max-age=300, must-revalidate

/privacy/*
  Cache-Control: public, max-age=300, must-revalidate

/terms/*
  Cache-Control: public, max-age=300, must-revalidate

/disclaimer/*
  Cache-Control: public, max-age=300, must-revalidate

/contact/*
  Cache-Control: public, max-age=300, must-revalidate

/robots.txt
  Cache-Control: public, max-age=3600

/sitemap.xml
  Cache-Control: public, max-age=3600
`);
await writeFile(join(dist, '_redirects'), `# Cloudflare Pages redirects for AP Score Calculator.
# Canonical policy after launch: / is available, but its canonical tag points to /ap-score-calculator-2026/.
# Keep / reachable for users and ads, and let canonical tags consolidate organic indexing to /ap-score-calculator-2026/.
# Do not add a / <-> /ap-score-calculator-2026/ redirect until Search Console / analytics data confirms it will not hurt UX or campaigns.
# If Cloudflare Pages exposes a *.pages.dev preview host publicly, prefer a dashboard-level custom-domain redirect
# or add a host-aware redirect rule there so apscorecalculator.store remains the only indexed production host.

# 301: old .html policy pages → clean directory URLs (fixes GSC "page redirects" issue)
/privacy.html  /privacy/  301
/terms.html  /terms/  301
/disclaimer.html  /disclaimer/  301
/contact.html  /contact/  301
`);
console.log(`Built ${pages.length} HTML pages into ${dist}`);
