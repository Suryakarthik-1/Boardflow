---
version: alpha
name: Boardflow
description: A shared whiteboard with a workshop-paper visual identity.
colors:
  paper: '#f8f7f1'
  ink: '#152d2a'
  muted: '#445954'
  primary: '#21433c'
  divider: '#d4d9cc'
  sticky-yellow: '#faedaa'
  sticky-peach: '#efd4c6'
  sticky-green: '#dcebd5'
typography:
  body:
    fontFamily: system-ui
    fontSize: 16px
    lineHeight: 1.55
  hero-accent:
    fontFamily: Georgia
    fontSize: 64px
    lineHeight: 0.97
rounded:
  action: 6px
  preview: 12px
spacing:
  control-target: 44px
  section-gap: 32px
components:
  page:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.ink}'
  secondary-copy:
    backgroundColor: '{colors.paper}'
    textColor: '{colors.muted}'
  decorative-divider:
    backgroundColor: '{colors.divider}'
  primary-action:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.paper}'
    rounded: '{rounded.action}'
  workshop-bar:
    backgroundColor: '{colors.primary}'
    textColor: '{colors.paper}'
  question-note:
    backgroundColor: '{colors.sticky-yellow}'
    textColor: '{colors.ink}'
  decision-note:
    backgroundColor: '{colors.sticky-peach}'
    textColor: '{colors.ink}'
  next-step-note:
    backgroundColor: '{colors.sticky-green}'
    textColor: '{colors.ink}'
---

## Overview

Boardflow should look like a workshop people can join, not a generic AI dashboard. Put the route to a shared board first. Give the sample enough visual space to show how real notes are organized, then let visitors open and edit that same example without creating a room.

## Colors

Use paper and ink for the page, forest for primary actions and board chrome. Reserve sticky colors for canvas content; labels, not color alone, identify lanes. Keep Dividers decorative; use the focus outline, not the divider color, to indicate interaction state.

## Typography

Use a system sans for controls and explanatory copy, italic Georgia for the second line of the landing headline, and monospace for workshop metadata. Keep board labels legible without zooming the page.

## Layout

Use a text-and-board split on desktop; stack the preview below the actions on narrow screens. The sample route keeps its local-only disclosure above the canvas. Shared rooms keep native tldraw placement for toolbars and menus.

## Components

Use a filled primary action for board creation, an underlined link for the sample, and plain text for loading and error messages. Maintain visible keyboard focus and a 44px minimum target for primary and sample actions.

## Do's and Don'ts

- Show specific workshop content instead of unlabelled decorative cards.
- Don’t imply the local sample syncs or saves edits.
- Don’t hard-code a provider name into the UI; deployments choose their provider.
