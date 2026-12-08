---
title: "Responsive app layout"
description: "Adapt a two-column app to a narrow window using a container query."
order: 260
---

# Responsive app layout

<a name="layout"></a>

## Use window content width

Start with a flexible main column and an actions column. On narrow windows, move actions below the editor. Use `minmax(0, 1fr)` so long text can wrap inside either layout.

```css
.example-notes {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 10rem;
  gap: 1rem;
}
@container (max-width: 520px) {
  .example-notes {
    grid-template-columns: minmax(0, 1fr);
  }
}
```

<a name="verify"></a>

## Verify the window

Resize the desktop window and open the app on a touch-sized viewport. Use keyboard navigation in both layouts, check both color modes, and verify overflow with long text in each locale.
