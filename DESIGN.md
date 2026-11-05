---
name: Akula
description: A dark catalog of agent skills that shows proof rather than popularity.
colors:
  bg: "#0a0b0d"
  surface: "#121318"
  surface-2: "#1a1c22"
  surface-hover: "#15161c"
  line: "#262931"
  line-strong: "#383c46"
  text: "#eef0f4"
  prose-text: "#d3d6dd"
  muted: "#a0a6b2"
  placeholder: "#7f8592"
  accent: "#8fb3ff"
  accent-hover: "#a8c4ff"
  accent-ink: "#0b1220"
  good: "#4fd19a"
  warn: "#f0bb4b"
  bad: "#ff6b70"
  none: "#a0a6b2"
typography:
  headline:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "30px"
    fontWeight: 650
    lineHeight: 1.2
    letterSpacing: "-0.02em"
  title:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "19px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  card-title:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.3
    letterSpacing: "-0.01em"
  body:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.55
  body-sm:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "13.5px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.55
  control:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1
  status:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 500
    lineHeight: 1.3
  verdict:
    fontFamily: "Onest, system-ui, sans-serif"
    fontSize: "13px"
    fontWeight: 600
    lineHeight: 1.25
  data:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "12.5px"
    fontWeight: 500
    lineHeight: 1
  data-table:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1
  data-label:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "11.5px"
    fontWeight: 400
    lineHeight: 1
  data-pill:
    fontFamily: "JetBrains Mono, ui-monospace, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  radius: "12px"
  radius-sm: "8px"
  radius-xs: "6px"
  pill: "999px"
spacing:
  hair: "4px"
  tight: "6px"
  base: "8px"
  row: "10px"
  inset: "12px"
  stack: "14px"
  mobile-gutter: "16px"
  panel: "20px"
  gutter: "24px"
  page-top: "40px"
  page-bottom: "72px"
components:
  button:
    backgroundColor: "{colors.surface-2}"
    textColor: "{colors.text}"
    typography: "{typography.control}"
    rounded: "{rounded.radius-sm}"
    padding: "0 16px"
    height: "40px"
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.control}"
    rounded: "{rounded.radius-sm}"
    padding: "0 16px"
    height: "40px"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
    textColor: "{colors.accent-ink}"
  button-sm:
    padding: "0 12px"
    height: "34px"
  input:
    backgroundColor: "{colors.bg}"
    textColor: "{colors.text}"
    rounded: "{rounded.radius-sm}"
    padding: "10px 12px"
  search:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.radius-sm}"
    padding: "0 12px"
    height: "40px"
    width: "320px"
  chip:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.muted}"
    rounded: "{rounded.pill}"
    padding: "0 12px"
    height: "32px"
  chip-selected:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    rounded: "{rounded.pill}"
  pill:
    textColor: "{colors.muted}"
    typography: "{typography.data-pill}"
    rounded: "{rounded.pill}"
    padding: "2px 9px"
  status-good:
    textColor: "{colors.good}"
    typography: "{typography.status}"
  status-warn:
    textColor: "{colors.warn}"
    typography: "{typography.status}"
  status-bad:
    textColor: "{colors.bad}"
    typography: "{typography.status}"
  status-none:
    textColor: "{colors.none}"
    typography: "{typography.status}"
  verdict-badge-good:
    textColor: "{colors.good}"
    typography: "{typography.verdict}"
    rounded: "{rounded.pill}"
    padding: "5px 11px"
  verdict-badge-warn:
    textColor: "{colors.warn}"
    typography: "{typography.verdict}"
    rounded: "{rounded.pill}"
    padding: "5px 11px"
  verdict-badge-bad:
    textColor: "{colors.bad}"
    typography: "{typography.verdict}"
    rounded: "{rounded.pill}"
    padding: "5px 11px"
  verdict-badge-none:
    textColor: "{colors.muted}"
    typography: "{typography.verdict}"
    rounded: "{rounded.pill}"
    padding: "5px 11px"
  card:
    backgroundColor: "{colors.surface}"
    textColor: "{colors.text}"
    rounded: "{rounded.radius}"
    padding: "18px 20px"
  card-hover:
    backgroundColor: "{colors.surface-hover}"
  section:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.radius}"
    padding: "20px"
  verdict-panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.radius}"
    padding: "16px"
  effect-axis:
    height: "12px"
  effect-interval:
    height: "4px"
  effect-point:
    size: "8px"
  top-bar:
    height: "60px"
---

# Design System: Akula

## Overview

**Creative North Star: "The Proof Ledger"**

Akula reads like a ledger of checks, not a shop window. Each skill is one horizontal row of evidence on a near-black ground: who made it, what the scanner found, what was measured per model, and the single recommendation those facts add up to. The eye runs along rows and down columns, the way it does on a statement, and every mark on the row has to be earned by a check that actually ran.

The system is dark, dense and quiet so that the few coloured marks carry weight. Surfaces step up only slightly from the ground and are held by thin borders. One cold blue handles everything the visitor can do; green, amber and red are kept for what the audit found. Numbers and identifiers sit in a monospace, sentences in a warm open sans, so data and commentary never blur.

The system rejects the marketplace card: no image, no price, no buy button. Absence is treated as content. What was not measured is drawn, labelled and left empty instead of being tidied away.

**Key Characteristics:**
- Near-black ground with two lighter surface steps and 1px borders
- Horizontal rows with no imagery: identity, metrics, verdict
- One blue accent for action and selection; audit colours for audit meaning only
- A confidence interval on a zero axis as the signature mark
- Sans for language, mono for data, Cyrillic-first
- Flat at rest, with no shadows anywhere

## Colors

A neutral near-black stack, one cold blue for action, and three audit signals that appear only when a check has something to report.

### Primary
- **Cold Signal Blue** (#8fb3ff): Primary button, selected filter chip, active tab underline, focus ring, input focus border, text selection, link and row-title hover, skip link, and the brand fin. Lightens to **Pale Signal Blue** (#a8c4ff) on primary button hover.
- **Blue Ink** (#0b1220): Text on any blue fill.

### Secondary
- **Audit Green** (#4fd19a): Passed: no findings, proven benefit, stable compatibility, the "use" recommendation.
- **Audit Amber** (#f0bb4b): Doubt: findings present, benefit not proven, unstable compatibility, the "caution" recommendation.
- **Audit Red** (#ff6b70): Harm: critical and high findings, measured harm, breakage, the "avoid" recommendation.
- **No-Claim Grey** (#a0a6b2): The audit makes no claim: not measured, too little data, or low-severity findings that do not move the recommendation. Same value as Quiet Text, kept as its own token because it plays a different role.

### Neutral
- **Near-Black Ground** (#0a0b0d): Page background and input fill.
- **Raised Slate** (#121318): Cards, sections, panels, chips, search field. Warms to **Hover Slate** (#15161c) under a hovered card.
- **Inset Slate** (#1a1c22): Secondary buttons, code excerpts, the neutral form error.
- **Hairline** (#262931): Default border, row dividers, header and footer rules.
- **Strong Hairline** (#383c46): Control borders, the verdict panel's neutral border, axis line and ticks, dashed empty states.
- **Paper White** (#eef0f4): Primary text. Long-form methodology copy steps down to **Soft Paper** (#d3d6dd).
- **Quiet Text** (#a0a6b2): Secondary text, labels, metadata, inactive navigation, the zero tick.
- **Placeholder Grey** (#7f8592): Input placeholders only.

### Named Rules

**The Audit Colour Rule.** Red, amber and green carry audit meaning only. They never decorate, never mark an interface state, and never appear on a filter chip. A form validation error is not an audit result, so it renders in neutral text on Inset Slate with no red at all.

**The One Accent Rule.** Blue means "you can act here" or "this is selected", and it signs the brand fin. It never colours a measurement or a result.

**The Grey Claims Nothing Rule.** Grey is the tone of no claim. It is never softened green or a mild amber, and it never stands in for "fine".

## Typography

**Body Font:** Onest (with system-ui, sans-serif)
**Label/Mono Font:** JetBrains Mono (with ui-monospace, monospace)

**Character:** Onest is a warm, open grotesque with a real Cyrillic, so Russian sentences read as naturally as Latin ones. JetBrains Mono is the instrument voice: anything that came out of a check or identifies a thing exactly.

### Hierarchy
- **Headline** (650, 30px, 1.2, -0.02em; 25px below 760px): One page title per view, balanced wrapping. Skill names wrap anywhere.
- **Title** (600, 19px, 1.3, -0.01em): Report section titles and empty-state titles. A plain 600 at 15px serves as the sub-heading inside a section.
- **Card Title** (600, 16px, 1.3, -0.01em): Skill name in a catalog row.
- **Body** (400, 15px, 1.55): Default text. Ledes hold to 62ch, section notes to 75ch, finding bodies to 80ch, methodology prose to 70ch.
- **Body Small** (400, 13.5px, 1.55): The workhorse of the dense UI: notes, field labels, table cells. Clamped descriptions and verdict reasons tighten to 1.45.
- **Label** (400, 12px): Metric names above values, in sentence case. Table headers run at 12.5px, weight 500.
- **Control** (500, 14px, 1): Buttons and tabs. The primary button steps up to 600.
- **Status** (500, 13px, 1.3) and **Verdict** (600, 13px, 1.25; 15px in the report's verdict panel): Audit words.
- **Data** (mono, 500, 12.5px, 1): Effect values, with tabular figures. Table numbers run at 13px, model names at 11.5px, pills at 12px.

### Named Rules

**The Data Is Mono Rule.** Measured values and exact identifiers are set in JetBrains Mono: effect values, rates, model names, tool names, file paths, hashes. Sentences about that data stay in Onest, including counts inside a phrase ("Файлов: 2 из 2") and on filter chips.

**The Cyrillic Rule.** Russian is the interface language. Any face added to the system must ship a true Cyrillic, and both current faces load the latin and cyrillic subsets. Labels stay in sentence case.

## Layout

The page is a single centred column capped at 1200px with 24px gutters (16px below 760px), under a sticky 60px header. Main content starts 40px below the header and ends 72px above the footer (24px and 48px below 760px). Task pages narrow to 720px; prose holds to 70ch.

The catalog is a vertical stack of full-width rows 10px apart. Each row is a three-part grid: identity (0.8fr), metrics (1.45fr), verdict (fixed 186px). The fixed verdict column keeps badges right-aligned on one edge down the page. The metrics block has its own columns: security 124px, effect flexible, requirements 118px.

The report is a single stack of bordered sections 14px apart, opened by a two-column head: title and metadata on the left, a 340px verdict panel on the right. Evidence follows the verdict.

Spacing is tight and small-stepped: 4, 6, 8, 10, 12 and 14px inside components, 16 to 20px for panel insets, 24px and up between page regions.

Responsive behaviour reflows rather than scales. At 1040px the card drops metrics to a second row under identity and verdict, and the report table becomes labelled stacked rows. At 900px the report head collapses to one column. At 760px cards go single-column with the verdict as a wrapping footer row, and the effect metric takes a full row. At 420px the methodology nav link leaves the header; the footer link remains.

## Elevation & Depth

The system is flat. There is no shadow anywhere; depth comes from tonal steps (ground, Raised Slate, Inset Slate) and 1px borders. Hover answers with a stronger border or a slightly lighter surface, never a lift. The sticky header is the one translucent layer: the ground at 88% with a 10px backdrop blur, so rows pass beneath it without a shadow to separate them.

### Named Rules

**The Flat Ledger Rule.** Surfaces do not float. A surface separates by tone and hairline, and it responds by changing border or tone, never by rising.

## Shapes

Corners are gently rounded and step down with size: panels and cards at 12px, controls at 8px, code excerpts and repo choices at 6px, focus outlines at 4px. Full pills (999px) belong to three things only: filter chips, data pills and the verdict badge. All borders are 1px; the only 2px strokes are the focus ring and the active tab underline.

### Named Rules

**The Dashed Means Absent Rule.** A dashed stroke means nothing is here yet: the unmeasured axis, an empty state, a file drop zone, and the broken ring of the no-claim icon. Dashes are never decoration.

## Components

Calm and instrument-like: controls stay in the background until the visitor reaches for them, and audit marks speak only when spoken for.

### Buttons
- **Shape:** Gently curved (8px), 40px tall; 34px for the small header variant.
- **Primary:** Blue fill, Blue Ink text, weight 600, 16px side padding. Reserved for the main action of a view.
- **Default:** Inset Slate fill, Paper White text, Strong Hairline border.
- **Hover / Focus:** Primary lightens; default takes a Quiet Text border, 0.15s. Focus is the global 2px blue ring at 2px offset.
- **Busy:** 0.6 opacity with a progress cursor, a spinning loader icon, and a present-tense label.

### Chips
- **Style:** Full pill, 32px tall, Raised Slate fill, Hairline border, Quiet Text, with a tabular count.
- **State:** Hover raises text and border; the selected chip fills blue with Blue Ink text. Chips filter by recommendation but never take that recommendation's audit colour.

### Data Pills
- **Style:** Mono 12px, transparent, Strong Hairline border, Quiet Text. They hold neutral facts such as tool names, binaries and hosts, and they wrap anywhere. They never carry a tone.

### Status Line
Icon, word and colour on one line, with no container. Green takes a checked circle, amber a triangle, red an alert circle, and grey a dashed circle, all at 14px. The word states what was observed: the clean scan says "Находок нет", never "safe", and scan coverage sits next to it.

### Verdict Badge
A full pill with a 1px border at 50 to 55% of the tone and an 11 to 12% tinted fill; the no-claim badge is border only. Icon at 14px, weight 600. It appears on the catalog row and in the report's verdict panel, which picks up a tone-mixed border and lists the reasons directly beneath the badge.

### Cards / Containers
- **Corner Style:** Soft (12px).
- **Background:** Raised Slate.
- **Shadow Strategy:** None, per the Flat Ledger Rule.
- **Border:** Hairline; catalog rows move to Strong Hairline and Hover Slate on hover.
- **Internal Padding:** 18px by 20px on rows, 20px on report sections and panels, 16px on small screens.
- **Content:** Rows have no image. Descriptions clamp to two lines. The whole row keeps the same order: identity, metrics, verdict, report link.

### Inputs / Fields
- **Style:** Ground fill, Strong Hairline border, 8px radius, 10px by 12px padding. The SKILL.md textarea is mono at 13px. The search field sits on Raised Slate at 40px with a leading icon, capped at 320px.
- **Focus:** Border turns blue.
- **Error:** A neutral message block with no audit colour, per the Audit Colour Rule.

### Navigation
- **Style:** Sticky translucent bar with the fin and wordmark at left, 14px text links in Quiet Text at right, and the small primary button last. Links lift to Paper White on hover.
- **Tabs:** Text tabs on a Hairline rule; the selected tab takes Paper White text and a 2px blue underline.

### Finding Row
A disclosure row on hairline dividers: chevron, status, title, mono file location. The chevron turns 90 degrees on open (0.2s), and critical findings open by default. The body holds the quoted excerpt on Inset Slate, the reason, and the fix.

### Effect Plot (signature)
A confidence interval on a zero axis, one row per model, so the reader sees at once whether the interval clears zero. A 1px Strong Hairline axis runs a fixed ±60 percentage points, with ticks at ±30 and a full-height Quiet Text zero tick at centre. The interval is a 4px rounded bar at 0.55 opacity with an 8px solid point at the mean, both in the verdict's tone, and the signed value sits right-aligned in mono. Report rows add the bounds in brackets. The interval grows outward from its centre on load (0.6s, expo-out easing).

When data is thin the zero axis stays and no mark is drawn, with a "—" in place of the value. When there are no measurements the axis goes dashed and keeps its zero tick, with "нет замеров" beside it. All motion stops under reduced-motion preferences, leaving the plot fully drawn.

**The Status Triad Rule.** Status always pairs icon, word and colour. Remove any one and the other two still have to read. The coloured figure on an effect plot is a measurement, not a status: position against zero and the printed sign carry its meaning, and the row's accessible name carries the word.

**The One Badge Rule.** The verdict is the only badge. Everything else the audit says is a status line, and neutral facts are data pills. A row or a report never carries two.

**The Shared Zero Rule.** The confidence interval on a zero axis is the signature, and all axes in a report share one zero line: the same fixed scale, the same width, the zero tick at the same position in every row, so models compare by eye. Never rescale an axis to fit its own data.

**The Unmeasured Rule.** Unmeasured stays visibly unmeasured. The effect slot on a catalog row and the effect and compatibility sections of a report stay in place and say so in words: an empty axis, a "—", a "Не измерено". Never drop those slots, draw an estimate, or let a missing number read as zero.

## Do's and Don'ts

### Do:
- **Do** keep green, amber and red for audit results, and render non-audit errors in neutral text on Inset Slate.
- **Do** build every status from the Status Line: icon, word and colour together.
- **Do** use the Verdict Badge once per row and once per report, with the reasons listed beneath it in the report.
- **Do** put every effect in a report on the shared ±60 axis, with ticks at ±30 and zero at centre.
- **Do** show absence explicitly: a dashed axis, "нет замеров", "—", "Не измерено".
- **Do** word a clean scan as what was observed ("Находок нет"), and keep coverage or its limit next to it.
- **Do** set measured values and identifiers in JetBrains Mono.
- **Do** separate surfaces with tone and 1px borders, and answer hover with border or tone.
- **Do** keep catalog rows horizontal in the order identity, metrics, verdict.

### Don't:
- **Don't** use a marketplace card: no image, no price, no buy button.
- **Don't** use red, amber or green for branding, emphasis, interface errors, or filter chips.
- **Don't** add a second accent, or put blue on a measurement or result.
- **Don't** signal status with colour alone, or with an icon alone.
- **Don't** add a badge for anything other than the verdict.
- **Don't** rescale an effect axis per row, or draw an interval or point where nothing was measured.
- **Don't** drop the effect slot or a report section because nothing was measured, and never show a missing value as zero.
- **Don't** add shadows.
- **Don't** use dashed strokes as decoration.
