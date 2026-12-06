/* @ds-bundle: {"format":3,"namespace":"OlympicFCTeamHubDesignSystem_40e7e1","components":[{"name":"Button","sourcePath":"components/core/Button.jsx"},{"name":"Card","sourcePath":"components/core/Card.jsx"},{"name":"FormPips","sourcePath":"components/core/FormPips.jsx"},{"name":"HomeAwayTag","sourcePath":"components/core/HomeAwayTag.jsx"},{"name":"Icon","sourcePath":"components/core/Icon.jsx"},{"name":"PositionTag","sourcePath":"components/core/PositionTag.jsx"},{"name":"StatTile","sourcePath":"components/core/StatTile.jsx"},{"name":"Unassigned","sourcePath":"components/core/Unassigned.jsx"},{"name":"Chip","sourcePath":"components/forms/Chip.jsx"},{"name":"Input","sourcePath":"components/forms/Input.jsx"},{"name":"Segmented","sourcePath":"components/forms/Segmented.jsx"},{"name":"DutyCard","sourcePath":"components/match/DutyCard.jsx"},{"name":"MatchRow","sourcePath":"components/match/MatchRow.jsx"},{"name":"ScoreboardHero","sourcePath":"components/match/ScoreboardHero.jsx"},{"name":"AppHeader","sourcePath":"components/navigation/AppHeader.jsx"},{"name":"BottomNav","sourcePath":"components/navigation/BottomNav.jsx"}],"sourceHashes":{"components/core/Button.jsx":"51d3def14ae5","components/core/Card.jsx":"4917d9fdae9c","components/core/FormPips.jsx":"eb32910e00a0","components/core/HomeAwayTag.jsx":"86aafbcf239d","components/core/Icon.jsx":"7a5be6e4952e","components/core/PositionTag.jsx":"e2569e9488f2","components/core/StatTile.jsx":"c45e6736d0e0","components/core/Unassigned.jsx":"6d3dd59d8de5","components/forms/Chip.jsx":"bcd684db105c","components/forms/Input.jsx":"8ced16abf177","components/forms/Segmented.jsx":"96273764b571","components/match/DutyCard.jsx":"c41ec3c8b806","components/match/MatchRow.jsx":"6e6ff0ec8690","components/match/ScoreboardHero.jsx":"54d0580934e1","components/navigation/AppHeader.jsx":"f850a8ac0116","components/navigation/BottomNav.jsx":"f0ab0d695fba","explorations/design-canvas.jsx":"bd8746af6e58","explorations/dir-a.jsx":"5ea2e967699c","explorations/dir-b.jsx":"64043b84d0f1","explorations/dir-c.jsx":"3934e2c7dcd8","explorations/dir-shared.jsx":"05af7579d72d","guidelines/cards/tweaks-panel.jsx":"6591467622ed","ui_kits/team-hub/calendar-screen.jsx":"26dc50367cd2","ui_kits/team-hub/data.js":"9c861743ecc3","ui_kits/team-hub/home-screen.jsx":"4d50a16fe7d6","ui_kits/team-hub/screens.jsx":"18fe8c11037e"},"inlinedExternals":[],"unexposedExports":[]} */

(() => {

const __ds_ns = (window.OlympicFCTeamHubDesignSystem_40e7e1 = window.OlympicFCTeamHubDesignSystem_40e7e1 || {});

const __ds_scope = {};

(__ds_ns.__errors = __ds_ns.__errors || []);

// components/core/Button.jsx
try { (() => {
/* App buttons. Full-width red primary is the default action style. */
const VARIANTS = {
  primary: {
    background: "var(--pitch)",
    color: "#fff"
  },
  ghost: {
    background: "var(--surface-inset)",
    color: "var(--text-body)"
  },
  danger: {
    background: "var(--red-tint)",
    color: "var(--red)"
  },
  whatsapp: {
    background: "var(--whatsapp)",
    color: "#fff"
  }
};
function Button({
  variant = "primary",
  full = true,
  children,
  onClick,
  disabled,
  style,
  type = "button"
}) {
  return /*#__PURE__*/React.createElement("button", {
    type: type,
    onClick: onClick,
    disabled: disabled,
    style: {
      ...VARIANTS[variant],
      border: "none",
      borderRadius: "var(--r-btn)",
      padding: full ? "14px" : "11px 18px",
      fontWeight: 700,
      fontSize: "var(--text-md)",
      width: full ? "100%" : "auto",
      cursor: disabled ? "default" : "pointer",
      opacity: disabled ? 0.5 : 1,
      fontFamily: "var(--font-body)",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      gap: 8,
      minHeight: "var(--hit-min)",
      ...style
    }
  }, children);
}
Object.assign(__ds_scope, { Button });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/Button.jsx", error: String((e && e.message) || e) }); }

// components/core/Card.jsx
try { (() => {
/* White card on paper — the app's universal container. */
function Card({
  label,
  children,
  onClick,
  style,
  className
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "card" + (className ? " " + className : ""),
    onClick: onClick,
    style: {
      background: "var(--surface-card)",
      border: "1px solid var(--border-hairline)",
      borderRadius: "var(--r-card)",
      padding: "var(--sp-4)",
      boxShadow: "var(--shadow-card)",
      marginBottom: 14,
      cursor: onClick ? "pointer" : undefined,
      ...style
    }
  }, label ? /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: "var(--text-2xs)",
      letterSpacing: "var(--label-tracking)",
      textTransform: "uppercase",
      color: "var(--text-muted)",
      fontWeight: 700,
      marginBottom: 10
    }
  }, label) : null, children);
}
Object.assign(__ds_scope, { Card });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/Card.jsx", error: String((e && e.message) || e) }); }

// components/core/FormPips.jsx
try { (() => {
/* Recent form pips — W green, D grey, L red. */
function FormPips({
  form = [],
  size = 26,
  style
}) {
  const bg = {
    W: "var(--win)",
    D: "var(--draw)",
    L: "var(--red)"
  };
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: 6,
      ...style
    }
  }, form.map((r, i) => /*#__PURE__*/React.createElement("span", {
    key: i,
    style: {
      width: size,
      height: size,
      borderRadius: 8,
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontWeight: 700,
      fontSize: 12,
      color: "#fff",
      background: bg[r] || bg.D
    }
  }, r)));
}
Object.assign(__ds_scope, { FormPips });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/FormPips.jsx", error: String((e && e.message) || e) }); }

// components/core/HomeAwayTag.jsx
try { (() => {
/* Home/Away marker tag used beside opponent names. */
function HomeAwayTag({
  ha,
  style
}) {
  const home = ha === "H";
  return /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-block",
      fontSize: 9,
      fontWeight: 800,
      padding: "2px 5px",
      borderRadius: 5,
      verticalAlign: "middle",
      background: home ? "var(--pitch-tint)" : "#eef0f2",
      color: home ? "var(--pitch)" : "#5b6b61",
      ...style
    }
  }, ha);
}
Object.assign(__ds_scope, { HomeAwayTag });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/HomeAwayTag.jsx", error: String((e && e.message) || e) }); }

// components/core/Icon.jsx
try { (() => {
/* Lucide icon paths (stroke style, 24×24 viewBox) — the exact icon set the
   source app imports from lucide-react. Copy path data, keep stroke=2. */
const PATHS = {
  home: [["path", {
    d: "m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"
  }], ["polyline", {
    points: "9 22 9 12 15 12 15 22"
  }]],
  calendar: [["rect", {
    x: 3,
    y: 4,
    width: 18,
    height: 18,
    rx: 2
  }], ["line", {
    x1: 16,
    y1: 2,
    x2: 16,
    y2: 6
  }], ["line", {
    x1: 8,
    y1: 2,
    x2: 8,
    y2: 6
  }], ["line", {
    x1: 3,
    y1: 10,
    x2: 21,
    y2: 10
  }]],
  "calendar-days": [["rect", {
    x: 3,
    y: 4,
    width: 18,
    height: 18,
    rx: 2
  }], ["line", {
    x1: 16,
    y1: 2,
    x2: 16,
    y2: 6
  }], ["line", {
    x1: 8,
    y1: 2,
    x2: 8,
    y2: 6
  }], ["line", {
    x1: 3,
    y1: 10,
    x2: 21,
    y2: 10
  }], ["path", {
    d: "M8 14h.01"
  }], ["path", {
    d: "M12 14h.01"
  }], ["path", {
    d: "M16 14h.01"
  }], ["path", {
    d: "M8 18h.01"
  }], ["path", {
    d: "M12 18h.01"
  }], ["path", {
    d: "M16 18h.01"
  }]],
  users: [["path", {
    d: "M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"
  }], ["circle", {
    cx: 9,
    cy: 7,
    r: 4
  }], ["path", {
    d: "M22 21v-2a4 4 0 0 0-3-3.87"
  }], ["path", {
    d: "M16 3.13a4 4 0 0 1 0 7.75"
  }]],
  apple: [["path", {
    d: "M12 20.94c1.5 0 2.75 1.06 4 1.06 3 0 6-8 6-12.22A4.91 4.91 0 0 0 17 5c-2.22 0-4 1.44-5 2-1-.56-2.78-2-5-2a4.9 4.9 0 0 0-5 4.78C2 14 5 22 8 22c1.25 0 2.5-1.06 4-1.06Z"
  }], ["path", {
    d: "M10 2c1 .5 2 2 2 5"
  }]],
  "bar-chart": [["path", {
    d: "M3 3v18h18"
  }], ["path", {
    d: "M18 17V9"
  }], ["path", {
    d: "M13 17V5"
  }], ["path", {
    d: "M8 17v-3"
  }]],
  sparkles: [["path", {
    d: "m12 3-1.912 5.813a2 2 0 0 1-1.275 1.275L3 12l5.813 1.912a2 2 0 0 1 1.275 1.275L12 21l1.912-5.813a2 2 0 0 1 1.275-1.275L21 12l-5.813-1.912a2 2 0 0 1-1.275-1.275L12 3Z"
  }], ["path", {
    d: "M5 3v4"
  }], ["path", {
    d: "M19 17v4"
  }], ["path", {
    d: "M3 5h4"
  }], ["path", {
    d: "M17 19h4"
  }]],
  "shield-check": [["path", {
    d: "M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z"
  }], ["path", {
    d: "m9 12 2 2 4-4"
  }]],
  "map-pin": [["path", {
    d: "M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"
  }], ["circle", {
    cx: 12,
    cy: 10,
    r: 3
  }]],
  clock: [["circle", {
    cx: 12,
    cy: 12,
    r: 10
  }], ["polyline", {
    points: "12 6 12 12 16 14"
  }]],
  "chevron-right": [["path", {
    d: "m9 18 6-6-6-6"
  }]],
  "chevron-left": [["path", {
    d: "m15 18-6-6 6-6"
  }]],
  send: [["path", {
    d: "m22 2-7 20-4-9-9-4Z"
  }], ["path", {
    d: "M22 2 11 13"
  }]],
  trophy: [["path", {
    d: "M6 9H4.5a2.5 2.5 0 0 1 0-5H6"
  }], ["path", {
    d: "M18 9h1.5a2.5 2.5 0 0 0 0-5H18"
  }], ["path", {
    d: "M4 22h16"
  }], ["path", {
    d: "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22"
  }], ["path", {
    d: "M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"
  }], ["path", {
    d: "M18 2H6v7a6 6 0 0 0 12 0V2Z"
  }]],
  cake: [["path", {
    d: "M20 21v-8a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8"
  }], ["path", {
    d: "M4 16s.5-1 2-1 2.5 2 4 2 2.5-2 4-2 2.5 2 4 2 2-1 2-1"
  }], ["path", {
    d: "M2 21h20"
  }], ["path", {
    d: "M7 8v3"
  }], ["path", {
    d: "M12 8v3"
  }], ["path", {
    d: "M17 8v3"
  }], ["path", {
    d: "M7 4h.01"
  }], ["path", {
    d: "M12 4h.01"
  }], ["path", {
    d: "M17 4h.01"
  }]],
  "clipboard-list": [["rect", {
    x: 8,
    y: 2,
    width: 8,
    height: 4,
    rx: 1
  }], ["path", {
    d: "M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2"
  }], ["path", {
    d: "M12 11h4"
  }], ["path", {
    d: "M12 16h4"
  }], ["path", {
    d: "M8 11h.01"
  }], ["path", {
    d: "M8 16h.01"
  }]],
  x: [["path", {
    d: "M18 6 6 18"
  }], ["path", {
    d: "m6 6 12 12"
  }]],
  plus: [["path", {
    d: "M5 12h14"
  }], ["path", {
    d: "M12 5v14"
  }]],
  check: [["path", {
    d: "M20 6 9 17l-5-5"
  }]]
};
function Icon({
  name,
  size = 16,
  strokeWidth = 2,
  color = "currentColor",
  style,
  className
}) {
  const parts = PATHS[name] || [];
  return /*#__PURE__*/React.createElement("svg", {
    width: size,
    height: size,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: color,
    strokeWidth: strokeWidth,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    style: style,
    className: className,
    "aria-hidden": "true"
  }, parts.map(([tag, attrs], i) => React.createElement(tag, {
    key: i,
    ...attrs
  })));
}
Icon.names = Object.keys(PATHS);
Object.assign(__ds_scope, { Icon });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/Icon.jsx", error: String((e && e.message) || e) }); }

// components/core/PositionTag.jsx
try { (() => {
/* Colour-coded position tag — GK amber, DEF blue, MID green, FWD red. */
const POS = {
  GK: {
    background: "var(--pos-gk-bg)",
    color: "var(--pos-gk-fg)"
  },
  DEF: {
    background: "var(--pos-def-bg)",
    color: "var(--pos-def-fg)"
  },
  MID: {
    background: "var(--pos-mid-bg)",
    color: "var(--pos-mid-fg)"
  },
  FWD: {
    background: "var(--pos-fwd-bg)",
    color: "var(--pos-fwd-fg)"
  }
};
function PositionTag({
  pos,
  style
}) {
  return /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-block",
      fontSize: 10,
      fontWeight: 800,
      padding: "2px 7px",
      borderRadius: "var(--r-tag)",
      letterSpacing: "0.04em",
      ...(POS[pos] || POS.MID),
      ...style
    }
  }, pos);
}
Object.assign(__ds_scope, { PositionTag });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/PositionTag.jsx", error: String((e && e.message) || e) }); }

// components/core/StatTile.jsx
try { (() => {
/* Soft inset stat tile — Anton number over tracked uppercase label. */
function StatTile({
  value,
  label,
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--surface-inset)",
      borderRadius: "var(--r-stat)",
      padding: "12px 8px",
      textAlign: "center",
      ...style
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "var(--disp-stat)",
      lineHeight: 1,
      textTransform: "uppercase"
    }
  }, value), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 10,
      letterSpacing: "0.1em",
      textTransform: "uppercase",
      color: "var(--text-muted)",
      marginTop: 4,
      fontWeight: 700
    }
  }, label));
}
Object.assign(__ds_scope, { StatTile });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/StatTile.jsx", error: String((e && e.message) || e) }); }

// components/core/Unassigned.jsx
try { (() => {
/* Clean empty-value treatment — replaces the bare "—" the old app showed.
   Renders a soft dashed capsule reading "Not assigned yet" (or custom text). */
function Unassigned({
  children = "Not assigned yet",
  style
}) {
  return /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-flex",
      alignItems: "center",
      gap: 6,
      border: "1.5px dashed var(--border-hairline)",
      borderRadius: "var(--r-chip)",
      padding: "4px 11px",
      fontSize: "var(--text-xs)",
      fontWeight: 600,
      color: "var(--text-muted)",
      background: "transparent",
      ...style
    }
  }, children);
}
Object.assign(__ds_scope, { Unassigned });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/core/Unassigned.jsx", error: String((e && e.message) || e) }); }

// components/forms/Chip.jsx
try { (() => {
/* Pill chip — quick suggestions, add-to-calendar, filters. */
function Chip({
  active = false,
  children,
  onClick,
  dashed = false,
  style
}) {
  return /*#__PURE__*/React.createElement("button", {
    onClick: onClick,
    style: {
      display: "inline-flex",
      alignItems: "center",
      gap: 6,
      border: dashed ? "1px dashed var(--border-hairline)" : "1px solid var(--border-hairline)",
      background: active ? "var(--pitch)" : "#fafbfa",
      color: active ? "#fff" : dashed ? "var(--text-muted)" : "var(--text-body)",
      borderColor: active ? "var(--pitch)" : undefined,
      borderRadius: "var(--r-chip)",
      padding: "7px 12px",
      fontSize: 12.5,
      fontWeight: 600,
      cursor: "pointer",
      fontFamily: "var(--font-body)",
      ...style
    }
  }, children);
}
Object.assign(__ds_scope, { Chip });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/forms/Chip.jsx", error: String((e && e.message) || e) }); }

// components/forms/Input.jsx
try { (() => {
/* Text input with the app's uppercase field label. */
function Input({
  label,
  value,
  onChange,
  placeholder,
  type = "text",
  note,
  style,
  inputStyle,
  onFocus,
  onBlur,
  rows
}) {
  const base = {
    width: "100%",
    border: "1px solid var(--border-hairline)",
    borderRadius: "var(--r-input)",
    padding: "11px 12px",
    fontSize: "var(--text-md)",
    fontFamily: "var(--font-body)",
    background: "#fafbfa",
    color: "var(--text-body)",
    outline: "none",
    boxSizing: "border-box",
    ...inputStyle
  };
  return /*#__PURE__*/React.createElement("div", {
    style: {
      marginBottom: 13,
      ...style
    }
  }, label ? /*#__PURE__*/React.createElement("label", {
    style: {
      fontSize: "var(--text-2xs)",
      fontWeight: 700,
      letterSpacing: "0.06em",
      textTransform: "uppercase",
      color: "var(--text-muted)",
      display: "block",
      marginBottom: 5
    }
  }, label) : null, rows ? /*#__PURE__*/React.createElement("textarea", {
    rows: rows,
    value: value,
    placeholder: placeholder,
    onChange: e => onChange && onChange(e.target.value),
    onFocus: onFocus,
    onBlur: onBlur,
    style: base
  }) : /*#__PURE__*/React.createElement("input", {
    type: type,
    value: value,
    placeholder: placeholder,
    onChange: e => onChange && onChange(e.target.value),
    onFocus: onFocus,
    onBlur: onBlur,
    style: base
  }), note ? /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: "var(--text-xs)",
      color: "var(--text-muted)",
      marginTop: 4,
      lineHeight: 1.5
    }
  }, note) : null);
}
Object.assign(__ds_scope, { Input });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/forms/Input.jsx", error: String((e && e.message) || e) }); }

// components/forms/Segmented.jsx
try { (() => {
/* Segmented control — equal-width buttons, selected segment fills red. */
function Segmented({
  options = [],
  value,
  onChange,
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: 6,
      ...style
    }
  }, options.map(o => {
    const opt = typeof o === "string" ? {
      id: o,
      label: o
    } : o;
    const sel = opt.id === value;
    return /*#__PURE__*/React.createElement("button", {
      key: opt.id,
      onClick: () => onChange && onChange(opt.id),
      style: {
        flex: 1,
        border: "1px solid " + (sel ? "var(--pitch)" : "var(--border-hairline)"),
        background: sel ? "var(--pitch)" : "#fafbfa",
        borderRadius: "var(--r-icon)",
        padding: 9,
        fontWeight: 700,
        fontSize: "var(--text-sm)",
        cursor: "pointer",
        color: sel ? "#fff" : "var(--text-muted)",
        fontFamily: "var(--font-body)"
      }
    }, opt.label);
  }));
}
Object.assign(__ds_scope, { Segmented });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/forms/Segmented.jsx", error: String((e && e.message) || e) }); }

// components/match/DutyCard.jsx
try { (() => {
/* Fruit-duty / goalkeeper duty card. Shows the clean "Not assigned yet"
   treatment when nobody is rostered (never a bare dash). */
function DutyCard({
  kind = "fruit",
  who,
  round,
  style
}) {
  const fruit = kind === "fruit";
  return /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      background: "var(--surface-card)",
      border: "1px solid var(--border-hairline)",
      borderRadius: "var(--r-card-sm)",
      padding: 13,
      ...style
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 34,
      height: 34,
      borderRadius: "var(--r-icon)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      marginBottom: 8,
      background: fruit ? "var(--amber-tint)" : "var(--pitch-tint)",
      color: fruit ? "var(--amber)" : "var(--pitch)"
    }
  }, /*#__PURE__*/React.createElement(__ds_scope.Icon, {
    name: fruit ? "apple" : "shield-check",
    size: 17
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: "var(--text-2xs)",
      letterSpacing: "var(--label-tracking)",
      textTransform: "uppercase",
      color: "var(--text-muted)",
      fontWeight: 700
    }
  }, fruit ? "Fruit duty" : "In goal"), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 5,
      minHeight: 24,
      display: "flex",
      alignItems: "center"
    }
  }, who ? /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: "var(--disp-row)",
      textTransform: "uppercase",
      lineHeight: 1
    }
  }, who) : /*#__PURE__*/React.createElement(__ds_scope.Unassigned, null)), round ? /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 10.5,
      color: "var(--text-muted)",
      marginTop: 4
    }
  }, round) : null);
}
Object.assign(__ds_scope, { DutyCard });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/match/DutyCard.jsx", error: String((e && e.message) || e) }); }

// components/match/MatchRow.jsx
try { (() => {
/* Fixture/result row in the layout the team likes:
   home team + crest LEFT · score CENTRE · away team + crest RIGHT.
   - The score is coloured by Olympic's result (green win / red loss / grey draw).
   - Olympic's side is visually highlighted so parents spot our team instantly.
   Upcoming games show kick-off time in the centre instead. */

function Side({
  name,
  crest,
  isUs,
  align
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      minWidth: 0,
      display: "flex",
      alignItems: "center",
      gap: 8,
      flexDirection: align === "right" ? "row-reverse" : "row"
    }
  }, crest ? /*#__PURE__*/React.createElement("img", {
    src: crest,
    alt: "",
    style: {
      width: 30,
      height: 30,
      objectFit: "cover",
      flexShrink: 0,
      borderRadius: "50%",
      boxShadow: isUs ? "0 0 0 2px var(--pitch)" : "none"
    }
  }) : /*#__PURE__*/React.createElement("span", {
    style: {
      width: 30,
      height: 30,
      borderRadius: "50%",
      flexShrink: 0,
      background: "var(--surface-inset)",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontSize: 10,
      fontWeight: 800,
      color: "var(--text-muted)"
    }
  }, "FC"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 13,
      fontWeight: isUs ? 800 : 600,
      color: isUs ? "var(--text-body)" : "var(--text-muted)",
      lineHeight: 1.25,
      textAlign: align,
      overflow: "hidden",
      display: "-webkit-box",
      WebkitLineClamp: 2,
      WebkitBoxOrient: "vertical"
    }
  }, name));
}
function MatchRow({
  round,
  date,
  homeName,
  awayName,
  homeCrest,
  awayCrest,
  homeScore = null,
  awayScore = null,
  olympicSide = "home",
  status = "played",
  time,
  onClick,
  style
}) {
  const usScore = olympicSide === "home" ? homeScore : awayScore;
  const themScore = olympicSide === "home" ? awayScore : homeScore;
  const played = status === "played" && usScore != null;
  const resColor = !played ? "var(--amber)" : usScore > themScore ? "var(--win)" : usScore < themScore ? "var(--red)" : "var(--draw)";
  return /*#__PURE__*/React.createElement("div", {
    onClick: onClick,
    style: {
      display: "flex",
      alignItems: "center",
      gap: 10,
      padding: "13px 4px",
      borderBottom: "1px solid var(--border-hairline)",
      cursor: onClick ? "pointer" : undefined,
      ...style
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 36,
      textAlign: "center",
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: 18,
      lineHeight: 1
    }
  }, round), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9.5,
      color: "var(--text-muted)",
      marginTop: 2
    }
  }, date)), /*#__PURE__*/React.createElement(Side, {
    name: homeName,
    crest: homeCrest,
    isUs: olympicSide === "home",
    align: "left"
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      width: 58,
      textAlign: "center",
      flexShrink: 0
    }
  }, played ? /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: 20,
      color: resColor,
      whiteSpace: "nowrap"
    }
  }, homeScore, "\u2013", awayScore) : /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 11,
      fontWeight: 700,
      color: resColor,
      textTransform: "uppercase",
      letterSpacing: "0.04em"
    }
  }, time || "TBC")), /*#__PURE__*/React.createElement(Side, {
    name: awayName,
    crest: awayCrest,
    isUs: olympicSide === "away",
    align: "right"
  }));
}
Object.assign(__ds_scope, { MatchRow });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/match/MatchRow.jsx", error: String((e && e.message) || e) }); }

// components/match/ScoreboardHero.jsx
try { (() => {
/* Dark "floodlit scoreboard" hero for the next match. Home team left,
   vs centre, away team right — with date/time/venue meta underneath. */
function ScoreboardHero({
  kicker = "HOME · ROUND 7",
  countdown,
  homeName,
  awayName,
  homeCrest,
  awayCrest,
  date,
  time,
  venue,
  onClick,
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    onClick: onClick,
    style: {
      background: "var(--board-grad)",
      color: "#fff",
      borderRadius: "var(--r-hero)",
      padding: 18,
      position: "relative",
      overflow: "hidden",
      border: "1px solid var(--board-line)",
      marginBottom: 14,
      cursor: onClick ? "pointer" : undefined,
      ...style
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      inset: 0,
      pointerEvents: "none",
      background: "repeating-linear-gradient(90deg, transparent, transparent 26px, rgba(255,255,255,.025) 26px, rgba(255,255,255,.025) 52px)"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 11,
      fontWeight: 700,
      letterSpacing: "0.12em",
      textTransform: "uppercase"
    }
  }, kicker), countdown ? /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 11,
      color: "rgba(255,255,255,.65)",
      display: "flex",
      alignItems: "center",
      gap: 5
    }
  }, /*#__PURE__*/React.createElement(__ds_scope.Icon, {
    name: "clock",
    size: 12
  }), " ", countdown) : null), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: 14,
      margin: "16px 0 6px",
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      textAlign: "center",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: 8
    }
  }, homeCrest ? /*#__PURE__*/React.createElement("img", {
    src: homeCrest,
    alt: "",
    style: {
      width: 38,
      height: 38,
      objectFit: "cover",
      borderRadius: "50%"
    }
  }) : null, /*#__PURE__*/React.createElement("span", {
    style: {
      fontWeight: 800,
      fontSize: 15,
      lineHeight: 1.2
    }
  }, homeName)), /*#__PURE__*/React.createElement("span", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: 14,
      textTransform: "uppercase",
      color: "rgba(255,255,255,.85)"
    }
  }, "vs"), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      textAlign: "center",
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      gap: 8
    }
  }, awayCrest ? /*#__PURE__*/React.createElement("img", {
    src: awayCrest,
    alt: "",
    style: {
      width: 38,
      height: 38,
      objectFit: "cover",
      borderRadius: "50%"
    }
  }) : null, /*#__PURE__*/React.createElement("span", {
    style: {
      fontWeight: 800,
      fontSize: 15,
      lineHeight: 1.2
    }
  }, awayName))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      justifyContent: "center",
      gap: 16,
      fontSize: 12,
      color: "rgba(255,255,255,.75)",
      position: "relative",
      marginTop: 8,
      flexWrap: "wrap"
    }
  }, date ? /*#__PURE__*/React.createElement("span", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: 5
    }
  }, /*#__PURE__*/React.createElement(__ds_scope.Icon, {
    name: "calendar",
    size: 12
  }), " ", date, time ? ` · ${time}` : "") : null, venue ? /*#__PURE__*/React.createElement("span", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: 5
    }
  }, /*#__PURE__*/React.createElement(__ds_scope.Icon, {
    name: "map-pin",
    size: 12
  }), " ", venue) : null));
}
Object.assign(__ds_scope, { ScoreboardHero });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/match/ScoreboardHero.jsx", error: String((e && e.message) || e) }); }

// components/navigation/AppHeader.jsx
try { (() => {
/* Compact app header — the refreshed treatment. One slim red bar:
   crest + team name on a single line, sticky, condenses further on scroll
   (pass `condensed` when scrollY > ~24). Replaces the old quarter-screen
   header while keeping the Olympic FC red identity. */
function AppHeader({
  title = "Olympic FC U8 Kangaroos White",
  kicker,
  subtitle,
  crest,
  condensed = false,
  right,
  style
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--header-grad)",
      color: "#fff",
      padding: condensed ? "10px 16px" : "14px 16px",
      position: "sticky",
      top: 0,
      zIndex: 20,
      display: "flex",
      alignItems: "center",
      gap: 10,
      transition: "padding var(--dur-fast) ease",
      paddingTop: condensed ? "calc(10px + env(safe-area-inset-top))" : "calc(14px + env(safe-area-inset-top))",
      ...style
    }
  }, crest ? /*#__PURE__*/React.createElement("img", {
    src: crest,
    alt: "",
    style: {
      width: condensed ? 26 : 32,
      height: condensed ? 26 : 32,
      objectFit: "contain",
      flexShrink: 0,
      filter: "var(--shadow-crest)",
      transition: "width var(--dur-fast) ease, height var(--dur-fast) ease",
      borderRadius: 8
    }
  }) : null, /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0,
      flex: 1
    }
  }, !condensed && kicker ? /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 10,
      letterSpacing: "0.18em",
      textTransform: "uppercase",
      fontWeight: 700,
      opacity: 0.85
    }
  }, kicker) : null, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 800,
      fontSize: condensed ? 14 : 16,
      lineHeight: 1.15,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis",
      transition: "font-size var(--dur-fast) ease"
    }
  }, title), !condensed && subtitle ? /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 11,
      color: "rgba(255,255,255,.7)",
      fontWeight: 500
    }
  }, subtitle) : null), right ? /*#__PURE__*/React.createElement("div", {
    style: {
      flexShrink: 0
    }
  }, right) : null);
}
Object.assign(__ds_scope, { AppHeader });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/navigation/AppHeader.jsx", error: String((e && e.message) || e) }); }

// components/navigation/BottomNav.jsx
try { (() => {
/* Floating dark bottom nav — tightened to 5 items max (the refresh groups
   Results under Calendar and Duties under Home). Hide it while a text field
   has focus by passing `hidden`. Sits above content with safe clearance:
   give scrollable pages padding-bottom: var(--nav-clearance). */
const DEFAULT_ITEMS = [{
  id: "home",
  label: "Home",
  icon: "home"
}, {
  id: "calendar",
  label: "Calendar",
  icon: "calendar-days"
}, {
  id: "squad",
  label: "Squad",
  icon: "users"
}, {
  id: "stats",
  label: "Stats",
  icon: "bar-chart"
}, {
  id: "ask",
  label: "Ask",
  icon: "sparkles"
}];
function BottomNav({
  items = DEFAULT_ITEMS,
  active = "home",
  onChange,
  hidden = false,
  style
}) {
  return /*#__PURE__*/React.createElement("nav", {
    style: {
      position: "fixed",
      bottom: "calc(14px + env(safe-area-inset-bottom))",
      left: "50%",
      transform: hidden ? "translate(-50%, 120px)" : "translateX(-50%)",
      width: "calc(100% - 28px)",
      maxWidth: 532,
      background: "var(--nav-bg)",
      backdropFilter: "blur(12px)",
      WebkitBackdropFilter: "blur(12px)",
      borderRadius: "var(--r-hero)",
      display: "flex",
      padding: "8px 6px",
      zIndex: 30,
      boxShadow: "var(--shadow-nav)",
      border: "1px solid var(--board-line)",
      transition: "transform var(--dur-rise) var(--ease-pop)",
      ...style
    }
  }, items.map(it => {
    const on = it.id === active;
    return /*#__PURE__*/React.createElement("button", {
      key: it.id,
      onClick: () => onChange && onChange(it.id),
      style: {
        flex: 1,
        background: on ? "#fff" : "none",
        border: "none",
        color: on ? "var(--accent-deep)" : "rgba(255,255,255,.6)",
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        gap: 3,
        padding: "7px 2px",
        cursor: "pointer",
        fontSize: 10,
        fontWeight: 700,
        letterSpacing: "0.03em",
        borderRadius: 13,
        transition: "all var(--dur-fast)",
        fontFamily: "var(--font-body)",
        minHeight: 48
      }
    }, /*#__PURE__*/React.createElement(__ds_scope.Icon, {
      name: it.icon,
      size: 18,
      strokeWidth: on ? 2.4 : 2
    }), /*#__PURE__*/React.createElement("span", {
      style: {
        textTransform: "uppercase"
      }
    }, it.label));
  }));
}
Object.assign(__ds_scope, { BottomNav });
})(); } catch (e) { __ds_ns.__errors.push({ path: "components/navigation/BottomNav.jsx", error: String((e && e.message) || e) }); }

// explorations/design-canvas.jsx
try { (() => {
// @ds-adherence-ignore -- omelette starter scaffold (raw elements/hex/px by design)

/* BEGIN USAGE */
// DesignCanvas.jsx — Figma-ish design canvas wrapper
// Warm gray grid bg + Sections + Artboards + PostIt notes.
// Exports (to window): DesignCanvas, DCSection, DCArtboard, DCPostIt.
// Artboards are reorderable (grip-drag), deletable, labels/titles are
// inline-editable, and any artboard can be opened in a fullscreen focus
// overlay (←/→/Esc). State persists to a .design-canvas.state.json sidecar
// via the host bridge. No assets, no deps.
//
// Usage:
//   <DesignCanvas>
//     <DCSection id="onboarding" title="Onboarding" subtitle="First-run variants">
//       <DCArtboard id="a" label="A · Dusk" width={260} height={480}>…</DCArtboard>
//       <DCArtboard id="b" label="B · Minimal" width={260} height={480}>…</DCArtboard>
//     </DCSection>
//   </DesignCanvas>
//
// Artboards are static design frames, not scroll regions — never use
// height: 100% + overflow: auto/scroll on inner elements; size each artboard
// to fit its content (explicit pixel height, or let it grow).
/* END USAGE */

const DC = {
  bg: '#f0eee9',
  grid: 'rgba(0,0,0,0.06)',
  label: 'rgba(60,50,40,0.7)',
  title: 'rgba(40,30,20,0.85)',
  subtitle: 'rgba(60,50,40,0.6)',
  postitBg: '#fef4a8',
  postitText: '#5a4a2a',
  font: '-apple-system, BlinkMacSystemFont, "Segoe UI", system-ui, sans-serif'
};

// One-time CSS injection (classes are dc-prefixed so they don't collide with
// the hosted design's own styles).
if (typeof document !== 'undefined' && !document.getElementById('dc-styles')) {
  const s = document.createElement('style');
  s.id = 'dc-styles';
  s.textContent = ['.dc-editable{cursor:text;outline:none;white-space:nowrap;border-radius:3px;padding:0 2px;margin:0 -2px}', '.dc-editable:focus{background:#fff;box-shadow:0 0 0 1.5px #c96442}', '[data-dc-slot]{transition:transform .18s cubic-bezier(.2,.7,.3,1)}', '[data-dc-slot].dc-dragging{transition:none;z-index:10;pointer-events:none}', '[data-dc-slot].dc-dragging .dc-card{box-shadow:0 12px 40px rgba(0,0,0,.25),0 0 0 2px #c96442;transform:scale(1.02)}',
  // isolation:isolate contains artboard content's z-indexes so a
  // z-indexed child (sticky navbar etc.) can't paint over .dc-header or
  // the .dc-menu popover that drops into the top of the card.
  '.dc-card{isolation:isolate;transition:box-shadow .15s,transform .15s}', '.dc-card *{scrollbar-width:none}', '.dc-card *::-webkit-scrollbar{display:none}',
  // Per-artboard header: grip + label on the left, delete/expand on the
  // right. Single flex row; when the artboard's on-screen width is too
  // narrow for both the label yields (ellipsis, then hidden entirely below
  // ~4ch via the container query) and the buttons stay on the row.
  '.dc-header{position:absolute;bottom:100%;left:-4px;margin-bottom:calc(4px * var(--dc-inv-zoom,1));z-index:2;', '  display:flex;align-items:center;container-type:inline-size}', '.dc-labelrow{display:flex;align-items:center;gap:4px;height:24px;flex:1 1 auto;min-width:0}', '.dc-grip{flex:0 0 auto;cursor:grab;display:flex;align-items:center;padding:5px 4px;border-radius:4px;transition:background .12s,opacity .12s}', '.dc-grip:hover{background:rgba(0,0,0,.08)}', '.dc-grip:active{cursor:grabbing}', '.dc-labeltext{flex:1 1 auto;min-width:0;cursor:pointer;border-radius:4px;padding:3px 6px;', '  display:flex;align-items:center;transition:background .12s;overflow:hidden}',
  // Below ~4ch of label room: hide the label entirely, and drop the grip to
  // hover-only (same reveal rule as .dc-btns) so a narrow header is clean
  // until the card is moused.
  '@container (max-width: 110px){', '  .dc-labeltext{display:none}', '  .dc-grip{opacity:0}', '  [data-dc-slot]:hover .dc-grip{opacity:1}', '}', '.dc-labeltext:hover{background:rgba(0,0,0,.05)}', '.dc-labeltext .dc-editable{overflow:hidden;text-overflow:ellipsis;max-width:100%}', '.dc-labeltext .dc-editable:focus{overflow:visible;text-overflow:clip}', '.dc-btns{flex:0 0 auto;margin-left:auto;display:flex;gap:2px;opacity:0;transition:opacity .12s}', '[data-dc-slot]:hover .dc-btns,.dc-btns:has(.dc-menu){opacity:1}', '.dc-expand,.dc-kebab{width:22px;height:22px;border-radius:5px;border:none;cursor:pointer;padding:0;', '  background:transparent;color:rgba(60,50,40,.7);display:flex;align-items:center;justify-content:center;', '  font:inherit;transition:background .12s,color .12s}', '.dc-expand:hover,.dc-kebab:hover{background:rgba(0,0,0,.06);color:#2a251f}',
  // Slot hosting an open menu floats above later siblings (which otherwise
  // paint on top — same z-index:auto, later DOM order) so the popup isn't
  // clipped by the next card.
  '[data-dc-slot]:has(.dc-menu){z-index:10}', '.dc-menu{position:absolute;top:100%;right:0;margin-top:4px;background:#fff;border-radius:8px;', '  box-shadow:0 8px 28px rgba(0,0,0,.18),0 0 0 1px rgba(0,0,0,.05);padding:4px;min-width:160px;z-index:10}', '.dc-menu button{display:block;width:100%;padding:7px 10px;border:0;background:transparent;', '  border-radius:5px;font-family:inherit;font-size:13px;font-weight:500;line-height:1.2;', '  color:#29261b;cursor:pointer;text-align:left;transition:background .12s;white-space:nowrap}', '.dc-menu button:hover{background:rgba(0,0,0,.05)}', '.dc-menu hr{border:0;border-top:1px solid rgba(0,0,0,.08);margin:4px 2px}', '.dc-menu .dc-danger{color:#c96442}', '.dc-menu .dc-danger:hover{background:rgba(201,100,66,.1)}',
  // Chrome (titles / labels / buttons) counter-scales against the viewport
  // zoom so it stays a constant on-screen size. --dc-inv-zoom is set by
  // DCViewport on every transform update and inherits to all descendants —
  // any overlay inside the world (e.g. a TweaksPanel on an artboard) can use
  // it the same way.
  //
  // The header uses transform:scale (out-of-flow, so layout impact doesn't
  // matter) with its world-space width set to card-width / inv-zoom so that
  // after counter-scaling its on-screen width exactly matches the card's —
  // that's what lets the container query + text-overflow behave against the
  // card's visible edge at every zoom level.
  //
  // The section head uses CSS zoom instead of transform so its layout box
  // grows with the counter-scale, pushing the card row down — otherwise the
  // constant-screen-size title would overflow into the (shrinking) world-
  // space gap and overlap the artboard headers at low zoom.
  '.dc-header{width:calc((100% + 4px) / var(--dc-inv-zoom,1));', '  transform:scale(var(--dc-inv-zoom,1));transform-origin:bottom left}', '.dc-sectionhead{zoom:var(--dc-inv-zoom,1)}'].join('\n');
  document.head.appendChild(s);
}
const DCCtx = React.createContext(null);

// Recursively unwrap React.Fragment so <>…</> grouping doesn't hide
// DCSection/DCArtboard children from the type-based walks below.
function dcFlatten(children) {
  const out = [];
  React.Children.forEach(children, c => {
    if (c && c.type === React.Fragment) out.push(...dcFlatten(c.props.children));else out.push(c);
  });
  return out;
}

// ─────────────────────────────────────────────────────────────
// DesignCanvas — stateful wrapper around the pan/zoom viewport.
// Owns runtime state (per-section order, renamed titles/labels, hidden
// artboards, focused artboard). Order/titles/labels/hidden persist to a
// .design-canvas.state.json
// sidecar next to the HTML. Reads go via plain fetch() so the saved
// arrangement is visible anywhere the HTML + sidecar are served together
// (omelette preview, direct link, downloaded zip). Writes go through the
// host's window.omelette bridge — editing requires the omelette runtime.
// Focus is ephemeral.
// ─────────────────────────────────────────────────────────────
const DC_STATE_FILE = '.design-canvas.state.json';
function DesignCanvas({
  children,
  minScale,
  maxScale,
  style
}) {
  const [state, setState] = React.useState({
    sections: {},
    focus: null
  });
  // Hold rendering until the sidecar read settles so the saved order/titles
  // appear on first paint (no source-order flash). didRead gates writes until
  // the read settles so the empty initial state can't clobber a slow read;
  // skipNextWrite suppresses the one echo-write that would otherwise follow
  // hydration.
  const [ready, setReady] = React.useState(false);
  const didRead = React.useRef(false);
  const skipNextWrite = React.useRef(false);
  React.useEffect(() => {
    let off = false;
    fetch('./' + DC_STATE_FILE).then(r => r.ok ? r.json() : null).then(saved => {
      if (off || !saved || !saved.sections) return;
      skipNextWrite.current = true;
      setState(s => ({
        ...s,
        sections: saved.sections
      }));
    }).catch(() => {}).finally(() => {
      didRead.current = true;
      if (!off) setReady(true);
    });
    const t = setTimeout(() => {
      if (!off) setReady(true);
    }, 150);
    return () => {
      off = true;
      clearTimeout(t);
    };
  }, []);
  React.useEffect(() => {
    if (!didRead.current) return;
    if (skipNextWrite.current) {
      skipNextWrite.current = false;
      return;
    }
    const t = setTimeout(() => {
      window.omelette?.writeFile(DC_STATE_FILE, JSON.stringify({
        sections: state.sections
      })).catch(() => {});
    }, 250);
    return () => clearTimeout(t);
  }, [state.sections]);

  // Build registries synchronously from children so FocusOverlay can read
  // them in the same render. Fragments are flattened; wrapping in other
  // elements still opts out of focus/reorder.
  const registry = {}; // slotId -> { sectionId, artboard }
  const sectionMeta = {}; // sectionId -> { title, subtitle, slotIds[] }
  const sectionOrder = [];
  dcFlatten(children).forEach(sec => {
    if (!sec || sec.type !== DCSection) return;
    const sid = sec.props.id ?? sec.props.title;
    if (!sid) return;
    sectionOrder.push(sid);
    const persisted = state.sections[sid] || {};
    const abs = [];
    dcFlatten(sec.props.children).forEach(ab => {
      if (!ab || ab.type !== DCArtboard) return;
      const aid = ab.props.id ?? ab.props.label;
      if (aid) abs.push([aid, ab]);
    });
    // hidden is scoped to one source revision — when the agent regenerates
    // (artboard-ID set changes), prior deletes don't apply to new content.
    const srcKey = abs.map(([k]) => k).join('\x1f');
    const hidden = persisted.srcKey === srcKey ? persisted.hidden || [] : [];
    const srcIds = [];
    abs.forEach(([aid, ab]) => {
      if (hidden.includes(aid)) return;
      registry[`${sid}/${aid}`] = {
        sectionId: sid,
        artboard: ab
      };
      srcIds.push(aid);
    });
    const kept = (persisted.order || []).filter(k => srcIds.includes(k));
    sectionMeta[sid] = {
      title: persisted.title ?? sec.props.title,
      subtitle: sec.props.subtitle,
      slotIds: [...kept, ...srcIds.filter(k => !kept.includes(k))]
    };
  });
  const api = React.useMemo(() => ({
    state,
    section: id => state.sections[id] || {},
    patchSection: (id, p) => setState(s => ({
      ...s,
      sections: {
        ...s.sections,
        [id]: {
          ...s.sections[id],
          ...(typeof p === 'function' ? p(s.sections[id] || {}) : p)
        }
      }
    })),
    setFocus: slotId => setState(s => ({
      ...s,
      focus: slotId
    }))
  }), [state]);

  // Esc exits focus; any outside pointerdown commits an in-progress rename.
  React.useEffect(() => {
    const onKey = e => {
      if (e.key === 'Escape') api.setFocus(null);
    };
    const onPd = e => {
      const ae = document.activeElement;
      if (ae && ae.isContentEditable && !ae.contains(e.target)) ae.blur();
    };
    document.addEventListener('keydown', onKey);
    document.addEventListener('pointerdown', onPd, true);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('pointerdown', onPd, true);
    };
  }, [api]);
  return /*#__PURE__*/React.createElement(DCCtx.Provider, {
    value: api
  }, /*#__PURE__*/React.createElement(DCViewport, {
    minScale: minScale,
    maxScale: maxScale,
    style: style
  }, ready && children), state.focus && registry[state.focus] && /*#__PURE__*/React.createElement(DCFocusOverlay, {
    entry: registry[state.focus],
    sectionMeta: sectionMeta,
    sectionOrder: sectionOrder
  }));
}

// ─────────────────────────────────────────────────────────────
// DCViewport — transform-based pan/zoom (internal)
//
// Input mapping (Figma-style):
//   • trackpad pinch  → zoom   (ctrlKey wheel; Safari gesture* events)
//   • trackpad scroll → pan    (two-finger)
//   • mouse wheel     → zoom   (notched; distinguished from trackpad scroll)
//   • middle-drag / primary-drag-on-bg → pan
//
// Transform state lives in a ref and is written straight to the DOM
// (translate3d + will-change) so wheel ticks don't go through React —
// keeps pans at 60fps on dense canvases.
// ─────────────────────────────────────────────────────────────
function DCViewport({
  children,
  minScale = 0.1,
  maxScale = 8,
  style = {}
}) {
  const vpRef = React.useRef(null);
  const worldRef = React.useRef(null);
  const tf = React.useRef({
    x: 0,
    y: 0,
    scale: 1
  });
  // Persist viewport across reloads so the user lands back where they were
  // after an agent edit or browser refresh. The sandbox origin is already
  // per-project; pathname keeps multiple canvas files in one project apart.
  const tfKey = 'dc-viewport:' + location.pathname;
  const saveT = React.useRef(0);
  const lastPostedScale = React.useRef();
  const apply = React.useCallback(() => {
    const {
      x,
      y,
      scale
    } = tf.current;
    const el = worldRef.current;
    if (!el) return;
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale})`;
    // Exposed for zoom-invariant chrome (labels, buttons, TweaksPanel).
    el.style.setProperty('--dc-inv-zoom', String(1 / scale));
    // Keep the host toolbar's % readout in sync with the canvas scale. Pan
    // ticks leave scale unchanged — skip the cross-frame post for those.
    if (lastPostedScale.current !== scale) {
      lastPostedScale.current = scale;
      window.parent.postMessage({
        type: '__dc_zoom',
        scale
      }, '*');
    }
    clearTimeout(saveT.current);
    saveT.current = setTimeout(() => {
      try {
        localStorage.setItem(tfKey, JSON.stringify(tf.current));
      } catch {}
    }, 200);
  }, [tfKey]);
  React.useLayoutEffect(() => {
    const flush = () => {
      clearTimeout(saveT.current);
      try {
        localStorage.setItem(tfKey, JSON.stringify(tf.current));
      } catch {}
    };
    try {
      const s = JSON.parse(localStorage.getItem(tfKey) || 'null');
      if (s && Number.isFinite(s.x) && Number.isFinite(s.y) && Number.isFinite(s.scale)) {
        tf.current = {
          x: s.x,
          y: s.y,
          scale: Math.min(maxScale, Math.max(minScale, s.scale))
        };
        apply();
      }
    } catch {}
    // Flush on pagehide and unmount so a reload within the 200ms debounce
    // window doesn't drop the last pan/zoom.
    window.addEventListener('pagehide', flush);
    return () => {
      window.removeEventListener('pagehide', flush);
      flush();
    };
  }, []);
  React.useEffect(() => {
    const vp = vpRef.current;
    if (!vp) return;
    const zoomAt = (cx, cy, factor) => {
      const r = vp.getBoundingClientRect();
      const px = cx - r.left,
        py = cy - r.top;
      const t = tf.current;
      const next = Math.min(maxScale, Math.max(minScale, t.scale * factor));
      const k = next / t.scale;
      // --dc-inv-zoom consumers (.dc-sectionhead's CSS zoom, each section's
      // marginBottom) reflow on every scale change, vertically shifting the
      // world layout — so a world point mathematically pinned under the cursor
      // drifts as you zoom (content creeps up on zoom-in, down on zoom-out).
      // Anchor the DOM element under the cursor instead: record its screen Y,
      // apply the transform + --dc-inv-zoom, then cancel whatever vertical
      // drift the reflow introduced so it stays put on screen.
      let marker = null,
        markerY0 = 0;
      if (k !== 1) {
        const hit = document.elementFromPoint(cx, cy);
        marker = hit && hit.closest ? hit.closest('[data-dc-slot],[data-dc-section]') : null;
        if (marker) markerY0 = marker.getBoundingClientRect().top;
      }
      // keep the world point under the cursor fixed
      t.x = px - (px - t.x) * k;
      t.y = py - (py - t.y) * k;
      t.scale = next;
      apply();
      if (marker) {
        // A pure zoom around (cx, cy) maps screen Y → cy + (Y - cy) * k. Any
        // departure after the --dc-inv-zoom reflow is the layout drift.
        const drift = marker.getBoundingClientRect().top - (cy + (markerY0 - cy) * k);
        if (Math.abs(drift) > 0.1) {
          t.y -= drift;
          apply();
        }
      }
    };

    // Mouse-wheel vs trackpad-scroll heuristic. A physical wheel sends
    // line-mode deltas (Firefox) or large integer pixel deltas with no X
    // component (Chrome/Safari, typically multiples of 100/120). Trackpad
    // two-finger scroll sends small/fractional pixel deltas, often with
    // non-zero deltaX. ctrlKey is set by the browser for trackpad pinch.
    const isMouseWheel = e => e.deltaMode !== 0 || e.deltaX === 0 && Number.isInteger(e.deltaY) && Math.abs(e.deltaY) >= 40;
    const onWheel = e => {
      e.preventDefault();
      if (isGesturing) return; // Safari: gesture* owns the pinch — discard concurrent wheels
      if ((e.ctrlKey || e.metaKey) && !isMouseWheel(e)) {
        // trackpad pinch, or ctrl/cmd + smooth-scroll mouse. Notched
        // wheels fall through to the fixed-step branch below.
        zoomAt(e.clientX, e.clientY, Math.exp(-e.deltaY * 0.01));
      } else if (isMouseWheel(e)) {
        // notched mouse wheel — fixed-ratio step per click
        zoomAt(e.clientX, e.clientY, Math.exp(-Math.sign(e.deltaY) * 0.18));
      } else {
        // trackpad two-finger scroll — pan
        tf.current.x -= e.deltaX;
        tf.current.y -= e.deltaY;
        apply();
      }
    };

    // Safari sends native gesture* events for trackpad pinch with a smooth
    // e.scale; preferring these over the ctrl+wheel fallback gives a much
    // better feel there. No-ops on other browsers. Safari also fires
    // ctrlKey wheel events during the same pinch — isGesturing makes
    // onWheel drop those entirely so they neither zoom nor pan.
    let gsBase = 1;
    let isGesturing = false;
    const onGestureStart = e => {
      e.preventDefault();
      isGesturing = true;
      gsBase = tf.current.scale;
    };
    const onGestureChange = e => {
      e.preventDefault();
      zoomAt(e.clientX, e.clientY, gsBase * e.scale / tf.current.scale);
    };
    const onGestureEnd = e => {
      e.preventDefault();
      isGesturing = false;
    };

    // Drag-pan: middle button anywhere, or primary button on canvas
    // background (anything that isn't an artboard or an inline editor).
    let drag = null;
    const onPointerDown = e => {
      const onBg = !e.target.closest('[data-dc-slot], .dc-editable');
      if (!(e.button === 1 || e.button === 0 && onBg)) return;
      e.preventDefault();
      vp.setPointerCapture(e.pointerId);
      drag = {
        id: e.pointerId,
        lx: e.clientX,
        ly: e.clientY
      };
      vp.style.cursor = 'grabbing';
    };
    const onPointerMove = e => {
      if (!drag || e.pointerId !== drag.id) return;
      tf.current.x += e.clientX - drag.lx;
      tf.current.y += e.clientY - drag.ly;
      drag.lx = e.clientX;
      drag.ly = e.clientY;
      apply();
    };
    const onPointerUp = e => {
      if (!drag || e.pointerId !== drag.id) return;
      vp.releasePointerCapture(e.pointerId);
      drag = null;
      vp.style.cursor = '';
    };

    // Host-driven zoom (toolbar % menu). Zooms around viewport centre so the
    // visible midpoint stays fixed — matching the host's iframe-zoom feel.
    const onHostMsg = e => {
      const d = e.data;
      if (d && d.type === '__dc_set_zoom' && typeof d.scale === 'number') {
        const r = vp.getBoundingClientRect();
        zoomAt(r.left + r.width / 2, r.top + r.height / 2, d.scale / tf.current.scale);
      } else if (d && d.type === '__dc_probe') {
        // Host's [readyGen] reset asks whether a canvas is present; it
        // fires on the iframe's native 'load', which for canvases with
        // images/fonts is after our mount-time announce, so re-announce.
        // Clear the pan-tick guard so apply() re-posts the current scale
        // even if it's unchanged — the host just reset dcScale to 1.
        window.parent.postMessage({
          type: '__dc_present'
        }, '*');
        lastPostedScale.current = undefined;
        apply();
      }
    };
    window.addEventListener('message', onHostMsg);
    // Announce canvas mode so the host toolbar proxies its % control here
    // instead of scaling the iframe element (which would just shrink the
    // viewport window of an infinite canvas). The apply() that follows emits
    // the initial __dc_zoom so the toolbar % is correct before first pinch.
    // lastPostedScale reset mirrors the __dc_probe handler: the layout
    // effect's restore-path apply() may already have posted the restored
    // scale (before __dc_present), so clear the guard to re-post it in order.
    window.parent.postMessage({
      type: '__dc_present'
    }, '*');
    lastPostedScale.current = undefined;
    apply();
    vp.addEventListener('wheel', onWheel, {
      passive: false
    });
    vp.addEventListener('gesturestart', onGestureStart, {
      passive: false
    });
    vp.addEventListener('gesturechange', onGestureChange, {
      passive: false
    });
    vp.addEventListener('gestureend', onGestureEnd, {
      passive: false
    });
    vp.addEventListener('pointerdown', onPointerDown);
    vp.addEventListener('pointermove', onPointerMove);
    vp.addEventListener('pointerup', onPointerUp);
    vp.addEventListener('pointercancel', onPointerUp);
    return () => {
      window.removeEventListener('message', onHostMsg);
      vp.removeEventListener('wheel', onWheel);
      vp.removeEventListener('gesturestart', onGestureStart);
      vp.removeEventListener('gesturechange', onGestureChange);
      vp.removeEventListener('gestureend', onGestureEnd);
      vp.removeEventListener('pointerdown', onPointerDown);
      vp.removeEventListener('pointermove', onPointerMove);
      vp.removeEventListener('pointerup', onPointerUp);
      vp.removeEventListener('pointercancel', onPointerUp);
    };
  }, [apply, minScale, maxScale]);
  const gridSvg = `url("data:image/svg+xml,%3Csvg width='120' height='120' xmlns='http://www.w3.org/2000/svg'%3E%3Cpath d='M120 0H0v120' fill='none' stroke='${encodeURIComponent(DC.grid)}' stroke-width='1'/%3E%3C/svg%3E")`;
  return /*#__PURE__*/React.createElement("div", {
    ref: vpRef,
    className: "design-canvas",
    style: {
      height: '100vh',
      width: '100vw',
      background: DC.bg,
      overflow: 'hidden',
      overscrollBehavior: 'none',
      touchAction: 'none',
      position: 'relative',
      fontFamily: DC.font,
      boxSizing: 'border-box',
      ...style
    }
  }, /*#__PURE__*/React.createElement("div", {
    ref: worldRef,
    style: {
      position: 'absolute',
      top: 0,
      left: 0,
      transformOrigin: '0 0',
      willChange: 'transform',
      width: 'max-content',
      minWidth: '100%',
      minHeight: '100%',
      padding: '60px 0 80px'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      inset: -6000,
      backgroundImage: gridSvg,
      backgroundSize: '120px 120px',
      pointerEvents: 'none',
      zIndex: -1
    }
  }), children));
}

// ─────────────────────────────────────────────────────────────
// DCSection — editable title + h-row of artboards in persisted order
// ─────────────────────────────────────────────────────────────
function DCSection({
  id,
  title,
  subtitle,
  children,
  gap = 48
}) {
  const ctx = React.useContext(DCCtx);
  const sid = id ?? title;
  const all = React.Children.toArray(dcFlatten(children));
  const artboards = all.filter(c => c && c.type === DCArtboard);
  const rest = all.filter(c => !(c && c.type === DCArtboard));
  const sec = ctx && sid && ctx.section(sid) || {};
  // Must match DesignCanvas's srcKey computation exactly (it filters falsy
  // IDs), or onDelete persists a srcKey that DesignCanvas never recognizes.
  const allIds = artboards.map(a => a.props.id ?? a.props.label).filter(Boolean);
  const srcKey = allIds.join('\x1f');
  const hidden = sec.srcKey === srcKey ? sec.hidden || [] : [];
  const srcOrder = allIds.filter(k => !hidden.includes(k));
  const order = React.useMemo(() => {
    const kept = (sec.order || []).filter(k => srcOrder.includes(k));
    return [...kept, ...srcOrder.filter(k => !kept.includes(k))];
  }, [sec.order, srcOrder.join('|')]);
  const byId = Object.fromEntries(artboards.map(a => [a.props.id ?? a.props.label, a]));

  // marginBottom counter-scales so the on-screen gap between sections stays
  // constant — otherwise at low zoom the (world-space) gap collapses while
  // the screen-constant sectionhead below it doesn't, and the title reads as
  // belonging to the section above. paddingBottom below is just enough for
  // the 24px artboard-header (abs-positioned above each card) plus ~8px, so
  // the title sits tight against its own row at every zoom.
  return /*#__PURE__*/React.createElement("div", {
    "data-dc-section": sid,
    style: {
      marginBottom: 'calc(80px * var(--dc-inv-zoom, 1))',
      position: 'relative'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      padding: '0 60px'
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "dc-sectionhead",
    style: {
      paddingBottom: 36
    }
  }, /*#__PURE__*/React.createElement(DCEditable, {
    tag: "div",
    value: sec.title ?? title,
    onChange: v => ctx && sid && ctx.patchSection(sid, {
      title: v
    }),
    style: {
      fontSize: 28,
      fontWeight: 600,
      color: DC.title,
      letterSpacing: -0.4,
      marginBottom: 6,
      display: 'inline-block'
    }
  }), subtitle && /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 16,
      color: DC.subtitle
    }
  }, subtitle))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: 'flex',
      gap,
      padding: '0 60px',
      alignItems: 'flex-start',
      width: 'max-content'
    }
  }, order.map(k => /*#__PURE__*/React.createElement(DCArtboardFrame, {
    key: k,
    sectionId: sid,
    artboard: byId[k],
    order: order,
    label: (sec.labels || {})[k] ?? byId[k].props.label,
    onRename: v => ctx && ctx.patchSection(sid, x => ({
      labels: {
        ...x.labels,
        [k]: v
      }
    })),
    onReorder: next => ctx && ctx.patchSection(sid, {
      order: next
    }),
    onDelete: () => ctx && ctx.patchSection(sid, x => ({
      hidden: [...(x.srcKey === srcKey ? x.hidden || [] : []), k],
      srcKey
    })),
    onFocus: () => ctx && ctx.setFocus(`${sid}/${k}`)
  }))), rest);
}

// DCArtboard — marker; rendered by DCArtboardFrame via DCSection.
function DCArtboard() {
  return null;
}

// Per-artboard export (kind: 'png' | 'html'). Both paths share the same
// self-contained clone: computed styles baked in, @font-face / <img> /
// inline-style background-image urls inlined as data URIs. PNG wraps the
// clone in foreignObject→canvas at 3× the artboard's natural width×height
// (same pipeline the host uses for page captures); HTML wraps it in a
// minimal standalone document. Both are independent of viewport zoom.
async function dcExport(node, w, h, name, kind) {
  try {
    await document.fonts.ready;
  } catch {}
  const toDataURL = url => fetch(url).then(r => r.blob()).then(b => new Promise(res => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = () => res(url);
    fr.readAsDataURL(b);
  })).catch(() => url);

  // Collect @font-face rules. ss.cssRules throws SecurityError on
  // cross-origin sheets (e.g. fonts.googleapis.com) — in that case fetch
  // the CSS text directly (those endpoints send ACAO:*) and regex-extract
  // the blocks. @import and @media/@supports are walked so nested
  // @font-face rules aren't missed.
  const fontRules = [],
    pending = [],
    seen = new Set();
  const scrapeCss = href => {
    if (seen.has(href)) return;
    seen.add(href);
    pending.push(fetch(href).then(r => r.text()).then(css => {
      for (const m of css.match(/@font-face\s*{[^}]*}/g) || []) fontRules.push({
        css: m,
        base: href
      });
      for (const m of css.matchAll(/@import\s+(?:url\()?['"]?([^'")\s;]+)/g)) scrapeCss(new URL(m[1], href).href);
    }).catch(() => {}));
  };
  const walk = (rules, base) => {
    for (const r of rules) {
      if (r.type === CSSRule.FONT_FACE_RULE) fontRules.push({
        css: r.cssText,
        base
      });else if (r.type === CSSRule.IMPORT_RULE && r.styleSheet) {
        const ibase = r.styleSheet.href || base;
        try {
          walk(r.styleSheet.cssRules, ibase);
        } catch {
          scrapeCss(ibase);
        }
      } else if (r.cssRules) walk(r.cssRules, base);
    }
  };
  for (const ss of document.styleSheets) {
    const base = ss.href || location.href;
    try {
      walk(ss.cssRules, base);
    } catch {
      if (ss.href) scrapeCss(ss.href);
    }
  }
  while (pending.length) await pending.shift();
  const fontCss = (await Promise.all(fontRules.map(async rule => {
    let out = rule.css,
      m;
    const re = /url\((['"]?)([^'")]+)\1\)/g;
    while (m = re.exec(rule.css)) {
      if (m[2].indexOf('data:') === 0) continue;
      let abs;
      try {
        abs = new URL(m[2], rule.base).href;
      } catch {
        continue;
      }
      out = out.split(m[0]).join('url("' + (await toDataURL(abs)) + '")');
    }
    return out;
  }))).join('\n');
  const cloneStyled = src => {
    if (src.nodeType === 8 || src.nodeType === 1 && src.tagName === 'SCRIPT') return document.createTextNode('');
    const dst = src.cloneNode(false);
    if (src.nodeType === 1) {
      const cs = getComputedStyle(src);
      let txt = '';
      for (let i = 0; i < cs.length; i++) txt += cs[i] + ':' + cs.getPropertyValue(cs[i]) + ';';
      dst.setAttribute('style', txt + 'animation:none;transition:none;');
      if (src.tagName === 'CANVAS') try {
        const im = document.createElement('img');
        im.src = src.toDataURL();
        im.setAttribute('style', txt);
        return im;
      } catch {}
    }
    for (let c = src.firstChild; c; c = c.nextSibling) dst.appendChild(cloneStyled(c));
    return dst;
  };
  const clone = cloneStyled(node);
  clone.setAttribute('xmlns', 'http://www.w3.org/1999/xhtml');
  // Drop the card's own shadow/radius so the export is a flush w×h rect;
  // the artboard's own background (if any) is already in the computed style.
  clone.style.boxShadow = 'none';
  clone.style.borderRadius = '0';
  const jobs = [];
  clone.querySelectorAll('img').forEach(el => {
    const s = el.getAttribute('src');
    if (s && s.indexOf('data:') !== 0) jobs.push(toDataURL(el.src).then(d => el.setAttribute('src', d)));
  });
  [clone, ...clone.querySelectorAll('*')].forEach(el => {
    const bg = el.style.backgroundImage;
    if (!bg) return;
    let m;
    const re = /url\(["']?([^"')]+)["']?\)/g;
    while (m = re.exec(bg)) {
      const tok = m[0],
        url = m[1];
      if (url.indexOf('data:') === 0) continue;
      jobs.push(toDataURL(url).then(d => {
        el.style.backgroundImage = el.style.backgroundImage.split(tok).join('url("' + d + '")');
      }));
    }
  });
  await Promise.all(jobs);
  const xml = new XMLSerializer().serializeToString(clone);
  const save = (blob, ext) => {
    if (!blob) return;
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = name + '.' + ext;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  };
  if (kind === 'html') {
    const html = '<!doctype html><html><head><meta charset="utf-8"><title>' + name + '</title>' + (fontCss ? '<style>' + fontCss + '</style>' : '') + '</head><body style="margin:0">' + xml + '</body></html>';
    return save(new Blob([html], {
      type: 'text/html'
    }), 'html');
  }

  // PNG: the SVG's own width/height must be the output resolution — an
  // <img>-loaded SVG rasterizes at its intrinsic size, so sizing it at 1×
  // and ctx.scale()-ing up would just upscale a 1× bitmap. viewBox maps the
  // w×h foreignObject onto the px·w × px·h SVG canvas so the browser renders
  // the HTML at full resolution.
  const px = 3;
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w * px + '" height="' + h * px + '" viewBox="0 0 ' + w + ' ' + h + '"><foreignObject width="' + w + '" height="' + h + '">' + (fontCss ? '<style><![CDATA[' + fontCss + ']]></style>' : '') + xml + '</foreignObject></svg>';
  const img = new Image();
  await new Promise((res, rej) => {
    img.onload = res;
    img.onerror = () => rej(new Error('svg load failed'));
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  });
  const cv = document.createElement('canvas');
  cv.width = w * px;
  cv.height = h * px;
  cv.getContext('2d').drawImage(img, 0, 0);
  cv.toBlob(blob => save(blob, 'png'), 'image/png');
}
function DCArtboardFrame({
  sectionId,
  artboard,
  label,
  order,
  onRename,
  onReorder,
  onFocus,
  onDelete
}) {
  const {
    id: rawId,
    label: rawLabel,
    width = 260,
    height = 480,
    children,
    style = {}
  } = artboard.props;
  const id = rawId ?? rawLabel;
  const ref = React.useRef(null);
  const cardRef = React.useRef(null);
  const menuRef = React.useRef(null);
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [confirming, setConfirming] = React.useState(false);

  // ⋯ menu: close on any outside pointerdown. Two-click delete lives inside
  // the menu — first click arms the row, second commits; closing disarms.
  React.useEffect(() => {
    if (!menuOpen) {
      setConfirming(false);
      return;
    }
    const off = e => {
      if (!menuRef.current || !menuRef.current.contains(e.target)) setMenuOpen(false);
    };
    document.addEventListener('pointerdown', off, true);
    return () => document.removeEventListener('pointerdown', off, true);
  }, [menuOpen]);
  const doExport = kind => {
    setMenuOpen(false);
    if (!cardRef.current) return;
    const name = String(label || id || 'artboard').replace(/[^\w\s.-]+/g, '_');
    dcExport(cardRef.current, width, height, name, kind).catch(e => console.error('[design-canvas] export failed:', e));
  };

  // Live drag-reorder: dragged card sticks to cursor; siblings slide into
  // their would-be slots in real time via transforms. DOM order only
  // changes on drop.
  const onGripDown = e => {
    e.preventDefault();
    e.stopPropagation();
    const me = ref.current;
    // translateX is applied in local (pre-scale) space but pointer deltas and
    // getBoundingClientRect().left are screen-space — divide by the viewport's
    // current scale so the dragged card tracks the cursor at any zoom level.
    const scale = me.getBoundingClientRect().width / me.offsetWidth || 1;
    const peers = Array.from(document.querySelectorAll(`[data-dc-section="${sectionId}"] [data-dc-slot]`));
    const homes = peers.map(el => ({
      el,
      id: el.dataset.dcSlot,
      x: el.getBoundingClientRect().left
    }));
    const slotXs = homes.map(h => h.x);
    const startIdx = order.indexOf(id);
    const startX = e.clientX;
    let liveOrder = order.slice();
    me.classList.add('dc-dragging');
    const layout = () => {
      for (const h of homes) {
        if (h.id === id) continue;
        const slot = liveOrder.indexOf(h.id);
        h.el.style.transform = `translateX(${(slotXs[slot] - h.x) / scale}px)`;
      }
    };
    const move = ev => {
      const dx = ev.clientX - startX;
      me.style.transform = `translateX(${dx / scale}px)`;
      const cur = homes[startIdx].x + dx;
      let nearest = 0,
        best = Infinity;
      for (let i = 0; i < slotXs.length; i++) {
        const d = Math.abs(slotXs[i] - cur);
        if (d < best) {
          best = d;
          nearest = i;
        }
      }
      if (liveOrder.indexOf(id) !== nearest) {
        liveOrder = order.filter(k => k !== id);
        liveOrder.splice(nearest, 0, id);
        layout();
      }
    };
    const up = () => {
      document.removeEventListener('pointermove', move);
      document.removeEventListener('pointerup', up);
      const finalSlot = liveOrder.indexOf(id);
      me.classList.remove('dc-dragging');
      me.style.transform = `translateX(${(slotXs[finalSlot] - homes[startIdx].x) / scale}px)`;
      // After the settle transition, kill transitions + clear transforms +
      // commit the reorder in the same frame so there's no visual snap-back.
      setTimeout(() => {
        for (const h of homes) {
          h.el.style.transition = 'none';
          h.el.style.transform = '';
        }
        if (liveOrder.join('|') !== order.join('|')) onReorder(liveOrder);
        requestAnimationFrame(() => requestAnimationFrame(() => {
          for (const h of homes) h.el.style.transition = '';
        }));
      }, 180);
    };
    document.addEventListener('pointermove', move);
    document.addEventListener('pointerup', up);
  };
  return /*#__PURE__*/React.createElement("div", {
    ref: ref,
    "data-dc-slot": id,
    style: {
      position: 'relative',
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "dc-header",
    "data-omelette-chrome": "",
    style: {
      color: DC.label
    },
    onPointerDown: e => e.stopPropagation()
  }, /*#__PURE__*/React.createElement("div", {
    className: "dc-labelrow"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dc-grip",
    onPointerDown: onGripDown,
    title: "Drag to reorder"
  }, /*#__PURE__*/React.createElement("svg", {
    width: "9",
    height: "13",
    viewBox: "0 0 9 13",
    fill: "currentColor"
  }, /*#__PURE__*/React.createElement("circle", {
    cx: "2",
    cy: "2",
    r: "1.1"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "7",
    cy: "2",
    r: "1.1"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "2",
    cy: "6.5",
    r: "1.1"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "7",
    cy: "6.5",
    r: "1.1"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "2",
    cy: "11",
    r: "1.1"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "7",
    cy: "11",
    r: "1.1"
  }))), /*#__PURE__*/React.createElement("div", {
    className: "dc-labeltext",
    onClick: onFocus,
    title: "Click to focus"
  }, /*#__PURE__*/React.createElement(DCEditable, {
    value: label,
    onChange: onRename,
    onClick: e => e.stopPropagation(),
    style: {
      fontSize: 15,
      fontWeight: 500,
      color: DC.label,
      lineHeight: 1
    }
  }))), /*#__PURE__*/React.createElement("div", {
    className: "dc-btns"
  }, /*#__PURE__*/React.createElement("div", {
    ref: menuRef,
    style: {
      position: 'relative'
    }
  }, /*#__PURE__*/React.createElement("button", {
    className: "dc-kebab",
    title: "More",
    onClick: () => setMenuOpen(o => !o)
  }, /*#__PURE__*/React.createElement("svg", {
    width: "12",
    height: "12",
    viewBox: "0 0 12 12",
    fill: "currentColor"
  }, /*#__PURE__*/React.createElement("circle", {
    cx: "2.5",
    cy: "6",
    r: "1.1"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "6",
    cy: "6",
    r: "1.1"
  }), /*#__PURE__*/React.createElement("circle", {
    cx: "9.5",
    cy: "6",
    r: "1.1"
  }))), menuOpen && /*#__PURE__*/React.createElement("div", {
    className: "dc-menu",
    onPointerDown: e => e.stopPropagation()
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => doExport('png')
  }, "Download PNG"), /*#__PURE__*/React.createElement("button", {
    onClick: () => doExport('html')
  }, "Download HTML"), /*#__PURE__*/React.createElement("hr", null), /*#__PURE__*/React.createElement("button", {
    className: "dc-danger",
    onClick: () => {
      if (confirming) {
        setMenuOpen(false);
        onDelete();
      } else setConfirming(true);
    }
  }, confirming ? 'Click again to delete' : 'Delete'))), /*#__PURE__*/React.createElement("button", {
    className: "dc-expand",
    onClick: onFocus,
    title: "Focus"
  }, /*#__PURE__*/React.createElement("svg", {
    width: "12",
    height: "12",
    viewBox: "0 0 12 12",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.6",
    strokeLinecap: "round"
  }, /*#__PURE__*/React.createElement("path", {
    d: "M7 1h4v4M5 11H1V7M11 1L7.5 4.5M1 11l3.5-3.5"
  }))))), /*#__PURE__*/React.createElement("div", {
    ref: cardRef,
    className: "dc-card",
    style: {
      borderRadius: 2,
      boxShadow: '0 1px 3px rgba(0,0,0,.08),0 4px 16px rgba(0,0,0,.06)',
      overflow: 'hidden',
      width,
      height,
      background: '#fff',
      ...style
    }
  }, children || /*#__PURE__*/React.createElement("div", {
    style: {
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#bbb',
      fontSize: 13,
      fontFamily: DC.font
    }
  }, id)));
}

// Inline rename — commits on blur or Enter.
function DCEditable({
  value,
  onChange,
  style,
  tag = 'span',
  onClick
}) {
  const T = tag;
  return /*#__PURE__*/React.createElement(T, {
    className: "dc-editable",
    contentEditable: true,
    suppressContentEditableWarning: true,
    onClick: onClick,
    onPointerDown: e => e.stopPropagation(),
    onBlur: e => onChange && onChange(e.currentTarget.textContent),
    onKeyDown: e => {
      if (e.key === 'Enter') {
        e.preventDefault();
        e.currentTarget.blur();
      }
    },
    style: style
  }, value);
}

// ─────────────────────────────────────────────────────────────
// Focus mode — overlay one artboard; ←/→ within section, ↑/↓ across
// sections, Esc or backdrop click to exit.
// ─────────────────────────────────────────────────────────────
function DCFocusOverlay({
  entry,
  sectionMeta,
  sectionOrder
}) {
  const ctx = React.useContext(DCCtx);
  const {
    sectionId,
    artboard
  } = entry;
  const sec = ctx.section(sectionId);
  const meta = sectionMeta[sectionId];
  const peers = meta.slotIds;
  const aid = artboard.props.id ?? artboard.props.label;
  const idx = peers.indexOf(aid);
  const secIdx = sectionOrder.indexOf(sectionId);
  const go = d => {
    const n = peers[(idx + d + peers.length) % peers.length];
    if (n) ctx.setFocus(`${sectionId}/${n}`);
  };
  const goSection = d => {
    // Sections whose artboards are all deleted have slotIds:[] — step past
    // them to the next non-empty section so ↑/↓ doesn't dead-end.
    const n = sectionOrder.length;
    for (let i = 1; i < n; i++) {
      const ns = sectionOrder[((secIdx + d * i) % n + n) % n];
      const first = sectionMeta[ns] && sectionMeta[ns].slotIds[0];
      if (first) {
        ctx.setFocus(`${ns}/${first}`);
        return;
      }
    }
  };
  React.useEffect(() => {
    const k = e => {
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        go(-1);
      }
      if (e.key === 'ArrowRight') {
        e.preventDefault();
        go(1);
      }
      if (e.key === 'ArrowUp') {
        e.preventDefault();
        goSection(-1);
      }
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        goSection(1);
      }
    };
    document.addEventListener('keydown', k);
    return () => document.removeEventListener('keydown', k);
  });
  const {
    width = 260,
    height = 480,
    children
  } = artboard.props;
  const [vp, setVp] = React.useState({
    w: window.innerWidth,
    h: window.innerHeight
  });
  React.useEffect(() => {
    const r = () => setVp({
      w: window.innerWidth,
      h: window.innerHeight
    });
    window.addEventListener('resize', r);
    return () => window.removeEventListener('resize', r);
  }, []);
  const scale = Math.max(0.1, Math.min((vp.w - 200) / width, (vp.h - 260) / height, 2));
  const [ddOpen, setDd] = React.useState(false);
  const Arrow = ({
    dir,
    onClick
  }) => /*#__PURE__*/React.createElement("button", {
    onClick: e => {
      e.stopPropagation();
      onClick();
    },
    style: {
      position: 'absolute',
      top: '50%',
      [dir]: 28,
      transform: 'translateY(-50%)',
      border: 'none',
      background: 'rgba(255,255,255,.08)',
      color: 'rgba(255,255,255,.9)',
      width: 44,
      height: 44,
      borderRadius: 22,
      fontSize: 18,
      cursor: 'pointer',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      transition: 'background .15s'
    },
    onMouseEnter: e => e.currentTarget.style.background = 'rgba(255,255,255,.18)',
    onMouseLeave: e => e.currentTarget.style.background = 'rgba(255,255,255,.08)'
  }, /*#__PURE__*/React.createElement("svg", {
    width: "18",
    height: "18",
    viewBox: "0 0 18 18",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "2",
    strokeLinecap: "round"
  }, /*#__PURE__*/React.createElement("path", {
    d: dir === 'left' ? 'M11 3L5 9l6 6' : 'M7 3l6 6-6 6'
  })));

  // Portal to body so position:fixed is the real viewport regardless of any
  // transform on DesignCanvas's ancestors (including the canvas zoom itself).
  return ReactDOM.createPortal(/*#__PURE__*/React.createElement("div", {
    onClick: () => ctx.setFocus(null),
    onWheel: e => e.preventDefault(),
    style: {
      position: 'fixed',
      inset: 0,
      zIndex: 100,
      background: 'rgba(24,20,16,.6)',
      backdropFilter: 'blur(14px)',
      fontFamily: DC.font,
      color: '#fff'
    }
  }, /*#__PURE__*/React.createElement("div", {
    onClick: e => e.stopPropagation(),
    style: {
      position: 'absolute',
      top: 0,
      left: 0,
      right: 0,
      height: 72,
      display: 'flex',
      alignItems: 'flex-start',
      padding: '16px 20px 0',
      gap: 16
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'relative'
    }
  }, /*#__PURE__*/React.createElement("button", {
    onClick: () => setDd(o => !o),
    style: {
      border: 'none',
      background: 'transparent',
      color: '#fff',
      cursor: 'pointer',
      padding: '6px 8px',
      borderRadius: 6,
      textAlign: 'left',
      fontFamily: 'inherit'
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      display: 'flex',
      alignItems: 'center',
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 18,
      fontWeight: 600,
      letterSpacing: -0.3
    }
  }, meta.title), /*#__PURE__*/React.createElement("svg", {
    width: "11",
    height: "11",
    viewBox: "0 0 11 11",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: "1.8",
    strokeLinecap: "round",
    style: {
      opacity: .7
    }
  }, /*#__PURE__*/React.createElement("path", {
    d: "M2 4l3.5 3.5L9 4"
  }))), meta.subtitle && /*#__PURE__*/React.createElement("span", {
    style: {
      display: 'block',
      fontSize: 13,
      opacity: .6,
      fontWeight: 400,
      marginTop: 2
    }
  }, meta.subtitle)), ddOpen && /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: '100%',
      left: 0,
      marginTop: 4,
      background: '#2a251f',
      borderRadius: 8,
      boxShadow: '0 8px 32px rgba(0,0,0,.4)',
      padding: 4,
      minWidth: 200,
      zIndex: 10
    }
  }, sectionOrder.filter(sid => sectionMeta[sid].slotIds.length).map(sid => /*#__PURE__*/React.createElement("button", {
    key: sid,
    onClick: () => {
      setDd(false);
      const f = sectionMeta[sid].slotIds[0];
      if (f) ctx.setFocus(`${sid}/${f}`);
    },
    style: {
      display: 'block',
      width: '100%',
      textAlign: 'left',
      border: 'none',
      cursor: 'pointer',
      background: sid === sectionId ? 'rgba(255,255,255,.1)' : 'transparent',
      color: '#fff',
      padding: '8px 12px',
      borderRadius: 5,
      fontSize: 14,
      fontWeight: sid === sectionId ? 600 : 400,
      fontFamily: 'inherit'
    }
  }, sectionMeta[sid].title)))), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }), /*#__PURE__*/React.createElement("button", {
    onClick: () => ctx.setFocus(null),
    onMouseEnter: e => e.currentTarget.style.background = 'rgba(255,255,255,.12)',
    onMouseLeave: e => e.currentTarget.style.background = 'transparent',
    style: {
      border: 'none',
      background: 'transparent',
      color: 'rgba(255,255,255,.7)',
      width: 32,
      height: 32,
      borderRadius: 16,
      fontSize: 20,
      cursor: 'pointer',
      lineHeight: 1,
      transition: 'background .12s'
    }
  }, "\xD7")), /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top: 64,
      bottom: 56,
      left: 100,
      right: 100,
      display: 'flex',
      flexDirection: 'column',
      alignItems: 'center',
      justifyContent: 'center',
      gap: 16
    }
  }, /*#__PURE__*/React.createElement("div", {
    onClick: e => e.stopPropagation(),
    style: {
      width: width * scale,
      height: height * scale,
      position: 'relative'
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width,
      height,
      transform: `scale(${scale})`,
      transformOrigin: 'top left',
      background: '#fff',
      borderRadius: 2,
      overflow: 'hidden',
      boxShadow: '0 20px 80px rgba(0,0,0,.4)'
    }
  }, children || /*#__PURE__*/React.createElement("div", {
    style: {
      height: '100%',
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      color: '#bbb'
    }
  }, aid))), /*#__PURE__*/React.createElement("div", {
    onClick: e => e.stopPropagation(),
    style: {
      fontSize: 14,
      fontWeight: 500,
      opacity: .85,
      textAlign: 'center'
    }
  }, (sec.labels || {})[aid] ?? artboard.props.label, /*#__PURE__*/React.createElement("span", {
    style: {
      opacity: .5,
      marginLeft: 10,
      fontVariantNumeric: 'tabular-nums'
    }
  }, idx + 1, " / ", peers.length))), /*#__PURE__*/React.createElement(Arrow, {
    dir: "left",
    onClick: () => go(-1)
  }), /*#__PURE__*/React.createElement(Arrow, {
    dir: "right",
    onClick: () => go(1)
  }), /*#__PURE__*/React.createElement("div", {
    onClick: e => e.stopPropagation(),
    style: {
      position: 'absolute',
      bottom: 20,
      left: '50%',
      transform: 'translateX(-50%)',
      display: 'flex',
      gap: 8
    }
  }, peers.map((p, i) => /*#__PURE__*/React.createElement("button", {
    key: p,
    onClick: () => ctx.setFocus(`${sectionId}/${p}`),
    style: {
      border: 'none',
      padding: 0,
      cursor: 'pointer',
      width: 6,
      height: 6,
      borderRadius: 3,
      background: i === idx ? '#fff' : 'rgba(255,255,255,.3)'
    }
  })))), document.body);
}

// ─────────────────────────────────────────────────────────────
// Post-it — absolute-positioned sticky note
// ─────────────────────────────────────────────────────────────
function DCPostIt({
  children,
  top,
  left,
  right,
  bottom,
  rotate = -2,
  width = 180
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      position: 'absolute',
      top,
      left,
      right,
      bottom,
      width,
      background: DC.postitBg,
      padding: '14px 16px',
      fontFamily: '"Comic Sans MS", "Marker Felt", "Segoe Print", cursive',
      fontSize: 14,
      lineHeight: 1.4,
      color: DC.postitText,
      boxShadow: '0 2px 8px rgba(0,0,0,0.12), 0 1px 2px rgba(0,0,0,0.08)',
      transform: `rotate(${rotate}deg)`,
      zIndex: 5
    }
  }, children);
}
Object.assign(window, {
  DesignCanvas,
  DCSection,
  DCArtboard,
  DCPostIt
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "explorations/design-canvas.jsx", error: String((e && e.message) || e) }); }

// explorations/dir-a.jsx
try { (() => {
// Direction A — "Compact Classic": today's app with the header shrunk to one
// slim line, 5-item nav, unified type (Anton = numbers only), clean empty states.
const {
  XIcon,
  XD,
  XNav,
  XDuties,
  XWeek,
  XStats
} = window;
function DirAHeader({
  condensed
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--header-grad)",
      color: "#fff",
      padding: condensed ? "10px 14px" : "13px 14px",
      display: "flex",
      alignItems: "center",
      gap: 10,
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: XD.crest,
    alt: "",
    style: {
      width: condensed ? 24 : 30,
      height: condensed ? 25 : 31,
      objectFit: "contain",
      filter: "drop-shadow(0 2px 6px rgba(0,0,0,.35))"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0,
      flex: 1
    }
  }, !condensed && /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9,
      letterSpacing: ".18em",
      textTransform: "uppercase",
      fontWeight: 700,
      opacity: .85
    }
  }, "Kangaroos K1 Central Hub \xB7 U8"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 800,
      fontSize: condensed ? 13.5 : 15.5,
      lineHeight: 1.15,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis"
    }
  }, "Olympic FC U8 Kangaroos White")), /*#__PURE__*/React.createElement("span", {
    style: {
      background: "rgba(255,255,255,.14)",
      border: "1px solid rgba(255,255,255,.28)",
      borderRadius: 999,
      padding: "5px 10px",
      fontSize: 10.5,
      fontWeight: 700,
      flexShrink: 0
    }
  }, "View"));
}
function DirAHero() {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--board-grad)",
      color: "#fff",
      borderRadius: 18,
      padding: 15,
      border: "1px solid var(--board-line)",
      marginBottom: 12,
      position: "relative",
      overflow: "hidden"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      inset: 0,
      background: "repeating-linear-gradient(90deg,transparent,transparent 26px,rgba(255,255,255,.025) 26px,rgba(255,255,255,.025) 52px)"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: ".12em",
      whiteSpace: "nowrap"
    }
  }, "HOME \xB7 ROUND 7"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 10,
      color: "rgba(255,255,255,.65)",
      display: "flex",
      alignItems: "center",
      gap: 4,
      whiteSpace: "nowrap"
    }
  }, /*#__PURE__*/React.createElement(XIcon, {
    n: "clock",
    s: 11
  }), " 1d 23h")), /*#__PURE__*/React.createElement("div", {
    className: "x-matchup",
    style: {
      margin: "13px 0 4px",
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-mside us"
  }, /*#__PURE__*/React.createElement("img", {
    src: XD.crest,
    alt: ""
  }), /*#__PURE__*/React.createElement("span", {
    className: "nm"
  }, "Olympic FC U8", /*#__PURE__*/React.createElement("br", null), "Kangaroos White")), /*#__PURE__*/React.createElement("div", {
    className: "x-mcentre"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: 22,
      lineHeight: 1
    }
  }, "08:00"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9.5,
      color: "rgba(255,255,255,.65)",
      marginTop: 3,
      fontWeight: 700,
      letterSpacing: ".06em"
    }
  }, "SAT 13 JUNE")), /*#__PURE__*/React.createElement("div", {
    className: "x-mside"
  }, /*#__PURE__*/React.createElement("img", {
    src: XD.oxley,
    alt: ""
  }), /*#__PURE__*/React.createElement("span", {
    className: "nm",
    style: {
      color: "rgba(255,255,255,.85)"
    }
  }, "Oxley United FC", /*#__PURE__*/React.createElement("br", null), "U8 Eagles"))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      justifyContent: "center",
      gap: 5,
      fontSize: 10.5,
      color: "rgba(255,255,255,.7)",
      marginTop: 9,
      position: "relative",
      alignItems: "center"
    }
  }, /*#__PURE__*/React.createElement(XIcon, {
    n: "pin",
    s: 11
  }), " J F O'Grady Memorial Park \u2013 Field 4C"));
}
function DirA() {
  return /*#__PURE__*/React.createElement("div", {
    className: "phone"
  }, /*#__PURE__*/React.createElement(DirAHeader, null), /*#__PURE__*/React.createElement("div", {
    className: "pcontent"
  }, /*#__PURE__*/React.createElement(DirAHero, null), /*#__PURE__*/React.createElement(XDuties, null), /*#__PURE__*/React.createElement(XWeek, null), /*#__PURE__*/React.createElement(XStats, null)), /*#__PURE__*/React.createElement(XNav, {
    active: "home"
  }));
}
function DirACondensed() {
  return /*#__PURE__*/React.createElement("div", {
    className: "phone",
    style: {
      height: 280
    }
  }, /*#__PURE__*/React.createElement(DirAHeader, {
    condensed: true
  }), /*#__PURE__*/React.createElement("div", {
    className: "pcontent",
    style: {
      paddingTop: 12
    }
  }, /*#__PURE__*/React.createElement(XWeek, {
    rows: 2
  }), /*#__PURE__*/React.createElement(XStats, null)), /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      height: 70,
      background: "linear-gradient(transparent, var(--paper))"
    }
  }));
}
Object.assign(window, {
  DirA,
  DirACondensed
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "explorations/dir-a.jsx", error: String((e && e.message) || e) }); }

// explorations/dir-b.jsx
try { (() => {
// Direction B — "Scoreboard Header": the header and the next-match hero merge
// into one red block, so the brand red does real work instead of repeating the
// team name. Cards slide up over its curved bottom.
const {
  XIcon: BIcon,
  XD: BD,
  XNav: BNav,
  XDuties: BDuties,
  XWeek: BWeek,
  XStats: BStats
} = window;
function DirBHeader({
  condensed
}) {
  if (condensed) {
    return /*#__PURE__*/React.createElement("div", {
      style: {
        background: "var(--header-grad)",
        color: "#fff",
        padding: "10px 14px",
        display: "flex",
        alignItems: "center",
        gap: 9,
        flexShrink: 0
      }
    }, /*#__PURE__*/React.createElement("img", {
      src: BD.crest,
      alt: "",
      style: {
        width: 24,
        height: 25,
        objectFit: "contain"
      }
    }), /*#__PURE__*/React.createElement("span", {
      style: {
        fontWeight: 800,
        fontSize: 13
      }
    }, "R7 \xB7 Sat 08:00"), /*#__PURE__*/React.createElement("span", {
      style: {
        fontSize: 12,
        fontWeight: 600,
        color: "rgba(255,255,255,.8)",
        whiteSpace: "nowrap",
        overflow: "hidden",
        textOverflow: "ellipsis",
        flex: 1
      }
    }, "vs Oxley United FC U8 Eagles"), /*#__PURE__*/React.createElement("img", {
      src: BD.oxley,
      alt: "",
      style: {
        width: 22,
        height: 22,
        objectFit: "contain",
        borderRadius: 6,
        flexShrink: 0
      }
    }));
  }
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: "var(--header-grad)",
      color: "#fff",
      padding: "12px 14px 30px",
      borderRadius: "0 0 26px 26px",
      flexShrink: 0,
      position: "relative",
      overflow: "hidden"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      inset: 0,
      background: "repeating-linear-gradient(90deg,transparent,transparent 26px,rgba(255,255,255,.03) 26px,rgba(255,255,255,.03) 52px)"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: 9,
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: BD.crest,
    alt: "",
    style: {
      width: 26,
      height: 27,
      objectFit: "contain",
      filter: "drop-shadow(0 2px 6px rgba(0,0,0,.35))"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 800,
      fontSize: 13.5,
      lineHeight: 1.1
    }
  }, "Kangaroos White"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9.5,
      opacity: .75,
      fontWeight: 600
    }
  }, "Olympic FC \xB7 U8 \xB7 K1 Central Hub")), /*#__PURE__*/React.createElement("span", {
    style: {
      background: "rgba(255,255,255,.14)",
      border: "1px solid rgba(255,255,255,.28)",
      borderRadius: 999,
      padding: "5px 10px",
      fontSize: 10.5,
      fontWeight: 700
    }
  }, "View")), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9.5,
      fontWeight: 700,
      letterSpacing: ".14em",
      textAlign: "center",
      margin: "16px 0 10px",
      opacity: .8,
      position: "relative"
    }
  }, "NEXT GAME \xB7 ROUND 7 \xB7 HOME"), /*#__PURE__*/React.createElement("div", {
    className: "x-matchup",
    style: {
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-mside us"
  }, /*#__PURE__*/React.createElement("img", {
    src: BD.crest,
    alt: "",
    style: {
      width: 46,
      height: 48
    }
  }), /*#__PURE__*/React.createElement("span", {
    className: "nm"
  }, "Olympic FC U8", /*#__PURE__*/React.createElement("br", null), "Kangaroos White")), /*#__PURE__*/React.createElement("div", {
    className: "x-mcentre"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: 26,
      lineHeight: 1
    }
  }, "08:00"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9.5,
      fontWeight: 700,
      letterSpacing: ".06em",
      opacity: .8,
      marginTop: 3
    }
  }, "SAT 13 JUNE"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9,
      opacity: .65,
      marginTop: 2,
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      gap: 3,
      whiteSpace: "nowrap"
    }
  }, /*#__PURE__*/React.createElement(BIcon, {
    n: "clock",
    s: 10
  }), " in 1d 23h")), /*#__PURE__*/React.createElement("div", {
    className: "x-mside"
  }, /*#__PURE__*/React.createElement("img", {
    src: BD.oxley,
    alt: "",
    style: {
      width: 46,
      height: 48
    }
  }), /*#__PURE__*/React.createElement("span", {
    className: "nm",
    style: {
      color: "rgba(255,255,255,.85)"
    }
  }, "Oxley United FC", /*#__PURE__*/React.createElement("br", null), "U8 Eagles"))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      justifyContent: "center",
      marginTop: 12,
      position: "relative"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      background: "rgba(255,255,255,.13)",
      borderRadius: 999,
      padding: "6px 13px",
      fontSize: 10.5,
      fontWeight: 600,
      display: "inline-flex",
      alignItems: "center",
      gap: 5
    }
  }, /*#__PURE__*/React.createElement(BIcon, {
    n: "pin",
    s: 11
  }), " J F O'Grady Memorial Park \u2013 Field 4C")));
}
function DirB() {
  return /*#__PURE__*/React.createElement("div", {
    className: "phone"
  }, /*#__PURE__*/React.createElement(DirBHeader, null), /*#__PURE__*/React.createElement("div", {
    className: "pcontent",
    style: {
      marginTop: -16
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-card",
    style: {
      display: "flex",
      alignItems: "center",
      gap: 10,
      padding: "11px 14px"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      display: "inline-flex",
      alignItems: "center",
      gap: 5,
      background: "var(--win-tint)",
      color: "var(--win)",
      borderRadius: 999,
      padding: "5px 11px",
      fontSize: 11,
      fontWeight: 800,
      whiteSpace: "nowrap"
    }
  }, /*#__PURE__*/React.createElement(BIcon, {
    n: "check",
    s: 11
  }), " 1 in"), /*#__PURE__*/React.createElement("span", {
    style: {
      background: "var(--soft)",
      color: "var(--muted)",
      borderRadius: 999,
      padding: "5px 11px",
      fontSize: 11,
      fontWeight: 800,
      whiteSpace: "nowrap"
    }
  }, "9 no reply"), /*#__PURE__*/React.createElement("span", {
    style: {
      marginLeft: "auto",
      fontSize: 11.5,
      fontWeight: 700,
      color: "var(--pitch)",
      whiteSpace: "nowrap"
    }
  }, "Mark in / out \u2192")), /*#__PURE__*/React.createElement(BDuties, null), /*#__PURE__*/React.createElement(BWeek, {
    rows: 2
  }), /*#__PURE__*/React.createElement(BStats, null)), /*#__PURE__*/React.createElement(BNav, {
    active: "home"
  }));
}
function DirBCondensed() {
  return /*#__PURE__*/React.createElement("div", {
    className: "phone",
    style: {
      height: 280
    }
  }, /*#__PURE__*/React.createElement(DirBHeader, {
    condensed: true
  }), /*#__PURE__*/React.createElement("div", {
    className: "pcontent",
    style: {
      paddingTop: 12
    }
  }, /*#__PURE__*/React.createElement(BWeek, {
    rows: 2
  }), /*#__PURE__*/React.createElement(BStats, null)), /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      height: 70,
      background: "linear-gradient(transparent, var(--paper))"
    }
  }));
}
Object.assign(window, {
  DirB,
  DirBCondensed
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "explorations/dir-b.jsx", error: String((e && e.message) || e) }); }

// explorations/dir-c.jsx
try { (() => {
// Direction C — "Clean Sheet": white-first. The red retreats to accents
// (active states, scores, the crest) so content carries the screen. Header is
// white with a hairline; nav is a light pill.
const {
  XIcon: CIcon,
  XD: CD,
  XNav: CNav,
  XWeek: CWeek,
  XStats: CStats
} = window;
function DirCHeader({
  condensed
}) {
  return /*#__PURE__*/React.createElement("div", {
    style: {
      background: "#fff",
      borderBottom: "1px solid var(--line)",
      padding: condensed ? "9px 14px" : "12px 14px",
      display: "flex",
      alignItems: "center",
      gap: 10,
      flexShrink: 0,
      boxShadow: condensed ? "0 2px 10px rgba(26,16,18,.06)" : "none"
    }
  }, /*#__PURE__*/React.createElement("img", {
    src: CD.crest,
    alt: "",
    style: {
      width: condensed ? 24 : 30,
      height: condensed ? 25 : 31,
      objectFit: "contain"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0,
      flex: 1
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 800,
      fontSize: condensed ? 13.5 : 15,
      lineHeight: 1.15,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis"
    }
  }, "Olympic FC U8 Kangaroos White"), !condensed && /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 10.5,
      color: "var(--muted)",
      fontWeight: 600
    }
  }, "Kangaroos K1 Central Hub \xB7 U8")), /*#__PURE__*/React.createElement("span", {
    style: {
      background: "var(--pitch-tint)",
      color: "var(--pitch)",
      borderRadius: 999,
      padding: "5px 11px",
      fontSize: 10.5,
      fontWeight: 800,
      flexShrink: 0
    }
  }, "View"));
}
function DirCHero() {
  return /*#__PURE__*/React.createElement("div", {
    className: "x-card",
    style: {
      padding: "16px 14px 14px"
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      justifyContent: "space-between",
      alignItems: "center",
      marginBottom: 14
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "x-label",
    style: {
      color: "var(--pitch)",
      whiteSpace: "nowrap",
      fontSize: 10
    }
  }, "Next game \xB7 Round 7 \xB7 Home"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 10.5,
      color: "var(--muted)",
      display: "flex",
      alignItems: "center",
      gap: 4,
      fontWeight: 600,
      whiteSpace: "nowrap"
    }
  }, /*#__PURE__*/React.createElement(CIcon, {
    n: "clock",
    s: 11
  }), " 1d 23h")), /*#__PURE__*/React.createElement("div", {
    className: "x-matchup"
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-mside us"
  }, /*#__PURE__*/React.createElement("img", {
    src: CD.crest,
    alt: "",
    style: {
      width: 44,
      height: 46
    }
  }), /*#__PURE__*/React.createElement("span", {
    className: "nm"
  }, "Olympic FC U8", /*#__PURE__*/React.createElement("br", null), "Kangaroos White")), /*#__PURE__*/React.createElement("div", {
    className: "x-mcentre"
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontFamily: "var(--font-display)",
      fontSize: 24,
      lineHeight: 1,
      color: "var(--pitch)"
    }
  }, "08:00"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 9.5,
      color: "var(--muted)",
      fontWeight: 700,
      letterSpacing: ".06em",
      marginTop: 3
    }
  }, "SAT 13 JUNE")), /*#__PURE__*/React.createElement("div", {
    className: "x-mside"
  }, /*#__PURE__*/React.createElement("img", {
    src: CD.oxley,
    alt: "",
    style: {
      width: 44,
      height: 46
    }
  }), /*#__PURE__*/React.createElement("span", {
    className: "nm",
    style: {
      color: "var(--muted)"
    }
  }, "Oxley United FC", /*#__PURE__*/React.createElement("br", null), "U8 Eagles"))), /*#__PURE__*/React.createElement("div", {
    style: {
      borderTop: "1px solid var(--line)",
      marginTop: 14,
      paddingTop: 11,
      display: "flex",
      alignItems: "center",
      justifyContent: "space-between",
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 11,
      color: "var(--muted)",
      display: "flex",
      alignItems: "center",
      gap: 5,
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement(CIcon, {
    n: "pin",
    s: 12,
    style: {
      flexShrink: 0
    }
  }), /*#__PURE__*/React.createElement("span", {
    style: {
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis"
    }
  }, "J F O'Grady Memorial Park \u2013 Field 4C")), /*#__PURE__*/React.createElement("span", {
    style: {
      background: "var(--pitch)",
      color: "#fff",
      borderRadius: 999,
      padding: "7px 13px",
      fontSize: 11,
      fontWeight: 800,
      flexShrink: 0
    }
  }, "I'm in \u2713")));
}
function DirCDuty() {
  return /*#__PURE__*/React.createElement("div", {
    className: "x-card",
    style: {
      padding: "11px 14px",
      display: "flex",
      alignItems: "center",
      gap: 14
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: 8,
      flex: 1,
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: 28,
      height: 28,
      borderRadius: 8,
      background: "var(--amber-tint)",
      color: "var(--amber)",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement(CIcon, {
    n: "apple",
    s: 14
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-label",
    style: {
      fontSize: 9
    }
  }, "Fruit duty"), /*#__PURE__*/React.createElement("span", {
    className: "x-unassigned",
    style: {
      marginTop: 2
    }
  }, "Not assigned yet"))), /*#__PURE__*/React.createElement("div", {
    style: {
      width: 1,
      alignSelf: "stretch",
      background: "var(--line)"
    }
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      alignItems: "center",
      gap: 8,
      flex: 1,
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      width: 28,
      height: 28,
      borderRadius: 8,
      background: "var(--pitch-tint)",
      color: "var(--pitch)",
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement(CIcon, {
    n: "shield",
    s: 14
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-label",
    style: {
      fontSize: 9
    }
  }, "In goal"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 800,
      fontSize: 13,
      marginTop: 2
    }
  }, "Spencer M."))));
}
function DirC() {
  return /*#__PURE__*/React.createElement("div", {
    className: "phone",
    style: {
      background: "var(--paper)",
      backgroundImage: "none"
    }
  }, /*#__PURE__*/React.createElement(DirCHeader, null), /*#__PURE__*/React.createElement("div", {
    className: "pcontent"
  }, /*#__PURE__*/React.createElement(DirCHero, null), /*#__PURE__*/React.createElement(DirCDuty, null), /*#__PURE__*/React.createElement(CWeek, null), /*#__PURE__*/React.createElement(CStats, null)), /*#__PURE__*/React.createElement(CNav, {
    active: "home",
    light: true
  }));
}
function DirCCondensed() {
  return /*#__PURE__*/React.createElement("div", {
    className: "phone",
    style: {
      height: 280,
      backgroundImage: "none"
    }
  }, /*#__PURE__*/React.createElement(DirCHeader, {
    condensed: true
  }), /*#__PURE__*/React.createElement("div", {
    className: "pcontent",
    style: {
      paddingTop: 12
    }
  }, /*#__PURE__*/React.createElement(CWeek, {
    rows: 2
  }), /*#__PURE__*/React.createElement(CStats, null)), /*#__PURE__*/React.createElement("div", {
    style: {
      position: "absolute",
      bottom: 0,
      left: 0,
      right: 0,
      height: 70,
      background: "linear-gradient(transparent, var(--paper))"
    }
  }));
}
Object.assign(window, {
  DirC,
  DirCCondensed
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "explorations/dir-c.jsx", error: String((e && e.message) || e) }); }

// explorations/dir-shared.jsx
try { (() => {
// Shared pieces for the Home direction explorations.
const XP = {
  home: ["m3 9 9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z", "M9 22V12h6v10"],
  cal: ["M16 2v4", "M8 2v4", "M3 10h18", "M8 14h.01", "M12 14h.01", "M16 14h.01", "M8 18h.01", "M12 18h.01", "M16 18h.01"],
  users: ["M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2", "M22 21v-2a4 4 0 0 0-3-3.87", "M16 3.13a4 4 0 0 1 0 7.75"],
  chart: ["M3 3v18h18", "M18 17V9", "M13 17V5", "M8 17v-3"],
  spark: ["m12 3-1.9 5.8a2 2 0 0 1-1.3 1.3L3 12l5.8 1.9a2 2 0 0 1 1.3 1.3L12 21l1.9-5.8a2 2 0 0 1 1.3-1.3L21 12l-5.8-1.9a2 2 0 0 1-1.3-1.3L12 3Z"],
  clock: ["M12 6v6l4 2"],
  pin: ["M20 10c0 6-8 12-8 12s-8-6-8-12a8 8 0 0 1 16 0Z"],
  apple: ["M12 20.94c1.5 0 2.75 1.06 4 1.06 3 0 6-8 6-12.22A4.91 4.91 0 0 0 17 5c-2.22 0-4 1.44-5 2-1-.56-2.78-2-5-2a4.9 4.9 0 0 0-5 4.78C2 14 5 22 8 22c1.25 0 2.5-1.06 4-1.06Z", "M10 2c1 .5 2 2 2 5"],
  shield: ["M20 13c0 5-3.5 7.5-7.66 8.95a1 1 0 0 1-.67-.01C7.5 20.5 4 18 4 13V6a1 1 0 0 1 1-1c2 0 4.5-1.2 6.24-2.72a1.17 1.17 0 0 1 1.52 0C14.51 3.81 17 5 19 5a1 1 0 0 1 1 1z", "m9 12 2 2 4-4"],
  trophy: ["M6 9H4.5a2.5 2.5 0 0 1 0-5H6", "M18 9h1.5a2.5 2.5 0 0 0 0-5H18", "M4 22h16", "M18 2H6v7a6 6 0 0 0 12 0V2Z", "M10 14.66V17c0 .55-.47.98-.97 1.21C7.85 18.75 7 20.24 7 22", "M14 14.66V17c0 .55.47.98.97 1.21C16.15 18.75 17 20.24 17 22"],
  board: ["M16 4h2a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h2", "M9 2h6v4H9z", "M12 11h4", "M12 16h4", "M8 11h.01", "M8 16h.01"],
  chev: ["m9 18 6-6-6-6"],
  check: ["M20 6 9 17l-5-5"]
};
function XIcon({
  n,
  s = 16,
  w = 2,
  style
}) {
  const extra = n === "clock" ? /*#__PURE__*/React.createElement("circle", {
    cx: "12",
    cy: "12",
    r: "10"
  }) : n === "pin" ? /*#__PURE__*/React.createElement("circle", {
    cx: "12",
    cy: "10",
    r: "3"
  }) : n === "cal" ? /*#__PURE__*/React.createElement("rect", {
    x: "3",
    y: "4",
    width: "18",
    height: "18",
    rx: "2"
  }) : null;
  return /*#__PURE__*/React.createElement("svg", {
    width: s,
    height: s,
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: w,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    style: style
  }, extra, (XP[n] || []).map((d, i) => /*#__PURE__*/React.createElement("path", {
    key: i,
    d: d
  })));
}
const XD = {
  crest: "../assets/olympic-fc-crest.png",
  oxley: "../assets/crests/oxley-united.png",
  ripley: "../assets/crests/ripley-valley.png",
  strikers: "../assets/crests/springfield-strikers.png"
};
function XNav({
  active = "home",
  light = false
}) {
  const items = [["home", "Home", "home"], ["cal", "Calendar", "cal"], ["users", "Squad", "users"], ["chart", "Stats", "chart"], ["spark", "Ask", "spark"]];
  return /*#__PURE__*/React.createElement("div", {
    className: "x-nav",
    style: light ? {
      background: "rgba(255,255,255,.96)",
      border: "1px solid var(--line)",
      boxShadow: "0 10px 30px rgba(26,16,18,.14)"
    } : null
  }, items.map(([icon, label, id]) => {
    const on = id === active;
    const lightStyle = light ? on ? {
      background: "var(--pitch-tint)",
      color: "var(--pitch)"
    } : {
      color: "var(--muted)"
    } : null;
    return /*#__PURE__*/React.createElement("div", {
      key: id,
      className: "it" + (on && !light ? " on" : ""),
      style: lightStyle
    }, /*#__PURE__*/React.createElement(XIcon, {
      n: icon,
      s: 17,
      w: on ? 2.4 : 2
    }), /*#__PURE__*/React.createElement("span", null, label));
  }));
}
function XDuties() {
  return /*#__PURE__*/React.createElement("div", {
    className: "x-duties"
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-duty fruit"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ic"
  }, /*#__PURE__*/React.createElement(XIcon, {
    n: "apple",
    s: 15
  })), /*#__PURE__*/React.createElement("div", {
    className: "x-label"
  }, "Fruit duty"), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 6
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "x-unassigned"
  }, "Not assigned yet")), /*#__PURE__*/React.createElement("div", {
    className: "rnd"
  }, "Round 7")), /*#__PURE__*/React.createElement("div", {
    className: "x-duty gk"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ic"
  }, /*#__PURE__*/React.createElement(XIcon, {
    n: "shield",
    s: 15
  })), /*#__PURE__*/React.createElement("div", {
    className: "x-label"
  }, "In goal"), /*#__PURE__*/React.createElement("div", {
    className: "who"
  }, "Spencer M."), /*#__PURE__*/React.createElement("div", {
    className: "rnd"
  }, "Round 7")));
}
function XWeek({
  rows = 3
}) {
  const data = [["THU", 11, "training", "board", "Training", "16:30 · JF O'Grady"], ["SAT", 13, "game", "trophy", "vs Oxley United FC U8 Eagles", "08:00 · J F O'Grady Memorial Park – Field 4C"], ["MON", 15, "training", "board", "Training", "16:30 · JF O'Grady"]].slice(0, rows);
  return /*#__PURE__*/React.createElement("div", {
    className: "x-card",
    style: {
      paddingTop: 10,
      paddingBottom: 4
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-label"
  }, "Next 7 days"), data.map(([dw, dn, kind, icon, t, m], i) => /*#__PURE__*/React.createElement("div", {
    className: "x-week-row",
    key: i
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-dayb"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dw"
  }, dw), /*#__PURE__*/React.createElement("div", {
    className: "dn"
  }, dn)), /*#__PURE__*/React.createElement("div", {
    className: "x-kic " + kind
  }, /*#__PURE__*/React.createElement(XIcon, {
    n: icon,
    s: 15
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-wt"
  }, t), /*#__PURE__*/React.createElement("div", {
    className: "x-wm"
  }, m)), /*#__PURE__*/React.createElement("span", {
    className: "x-chev"
  }, /*#__PURE__*/React.createElement(XIcon, {
    n: "chev",
    s: 15
  })))));
}
function XStats() {
  const s = [["1", "Won"], ["2", "Drew"], ["2", "Lost"], ["5", "PTS"]];
  return /*#__PURE__*/React.createElement("div", {
    className: "x-card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "x-label",
    style: {
      marginBottom: 8
    }
  }, "Season so far"), /*#__PURE__*/React.createElement("div", {
    className: "x-statgrid"
  }, s.map(([v, k]) => /*#__PURE__*/React.createElement("div", {
    className: "x-stat",
    key: k
  }, /*#__PURE__*/React.createElement("div", {
    className: "v"
  }, v), /*#__PURE__*/React.createElement("div", {
    className: "k"
  }, k)))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: 5,
      marginTop: 10,
      alignItems: "center"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "x-label",
    style: {
      marginRight: 6
    }
  }, "Form"), ["D", "L", "L", "D", "W"].map((r, i) => /*#__PURE__*/React.createElement("span", {
    key: i,
    style: {
      width: 22,
      height: 22,
      borderRadius: 7,
      display: "inline-flex",
      alignItems: "center",
      justifyContent: "center",
      fontWeight: 700,
      fontSize: 10.5,
      color: "#fff",
      background: r === "W" ? "var(--win)" : r === "L" ? "var(--red)" : "var(--draw)"
    }
  }, r))));
}
Object.assign(window, {
  XIcon,
  XD,
  XNav,
  XDuties,
  XWeek,
  XStats
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "explorations/dir-shared.jsx", error: String((e && e.message) || e) }); }

// guidelines/cards/tweaks-panel.jsx
try { (() => {
// @ds-adherence-ignore -- omelette starter scaffold (raw elements/hex/px by design)

/* BEGIN USAGE */
// tweaks-panel.jsx
// Reusable Tweaks shell + form-control helpers.
// Exports (to window): useTweaks, TweaksPanel, TweakSection, TweakRow, TweakSlider,
//   TweakToggle, TweakRadio, TweakSelect, TweakText, TweakNumber, TweakColor, TweakButton.
//
// Owns the host protocol (listens for __activate_edit_mode / __deactivate_edit_mode,
// posts __edit_mode_available / __edit_mode_set_keys / __edit_mode_dismissed) so
// individual prototypes don't re-roll it. Ships a consistent set of controls so you
// don't hand-draw <input type="range">, segmented radios, steppers, etc.
//
// Usage (in an HTML file that loads React + Babel):
//
//   const TWEAK_DEFAULTS = /*EDITMODE-BEGIN*/{
//     "primaryColor": "#D97757",
//     "palette": ["#D97757", "#29261b", "#f6f4ef"],
//     "fontSize": 16,
//     "density": "regular",
//     "dark": false
//   }/*EDITMODE-END*/;
//
//   function App() {
//     const [t, setTweak] = useTweaks(TWEAK_DEFAULTS);
//     return (
//       <div style={{ fontSize: t.fontSize, color: t.primaryColor }}>
//         Hello
//         <TweaksPanel>
//           <TweakSection label="Typography" />
//           <TweakSlider label="Font size" value={t.fontSize} min={10} max={32} unit="px"
//                        onChange={(v) => setTweak('fontSize', v)} />
//           <TweakRadio  label="Density" value={t.density}
//                        options={['compact', 'regular', 'comfy']}
//                        onChange={(v) => setTweak('density', v)} />
//           <TweakSection label="Theme" />
//           <TweakColor  label="Primary" value={t.primaryColor}
//                        options={['#D97757', '#2A6FDB', '#1F8A5B', '#7A5AE0']}
//                        onChange={(v) => setTweak('primaryColor', v)} />
//           <TweakColor  label="Palette" value={t.palette}
//                        options={[['#D97757', '#29261b', '#f6f4ef'],
//                                  ['#475569', '#0f172a', '#f1f5f9']]}
//                        onChange={(v) => setTweak('palette', v)} />
//           <TweakToggle label="Dark mode" value={t.dark}
//                        onChange={(v) => setTweak('dark', v)} />
//         </TweaksPanel>
//       </div>
//     );
//   }
//
// TweakRadio is the segmented control for 2–3 short options (auto-falls-back to
// TweakSelect past ~16/~10 chars per label); reach for TweakSelect directly when
// options are many or long. For color tweaks always curate 3-4 options rather than
// a free picker; an option can also be a whole 2–5 color palette (the stored value
// is the array). The Tweak* controls are a floor, not a ceiling — build custom
// controls inside the panel if a tweak calls for UI they don't cover.
/* END USAGE */
// ─────────────────────────────────────────────────────────────────────────────

const __TWEAKS_STYLE = `
  .twk-panel{position:fixed;right:16px;bottom:16px;z-index:2147483646;width:280px;
    max-height:calc(100vh - 32px);display:flex;flex-direction:column;
    transform:scale(var(--dc-inv-zoom,1));transform-origin:bottom right;
    background:rgba(250,249,247,.78);color:#29261b;
    -webkit-backdrop-filter:blur(24px) saturate(160%);backdrop-filter:blur(24px) saturate(160%);
    border:.5px solid rgba(255,255,255,.6);border-radius:14px;
    box-shadow:0 1px 0 rgba(255,255,255,.5) inset,0 12px 40px rgba(0,0,0,.18);
    font:11.5px/1.4 ui-sans-serif,system-ui,-apple-system,sans-serif;overflow:hidden}
  .twk-hd{display:flex;align-items:center;justify-content:space-between;
    padding:10px 8px 10px 14px;cursor:move;user-select:none}
  .twk-hd b{font-size:12px;font-weight:600;letter-spacing:.01em}
  .twk-x{appearance:none;border:0;background:transparent;color:rgba(41,38,27,.55);
    width:22px;height:22px;border-radius:6px;cursor:default;font-size:13px;line-height:1}
  .twk-x:hover{background:rgba(0,0,0,.06);color:#29261b}
  .twk-body{padding:2px 14px 14px;display:flex;flex-direction:column;gap:10px;
    overflow-y:auto;overflow-x:hidden;min-height:0;
    scrollbar-width:thin;scrollbar-color:rgba(0,0,0,.15) transparent}
  .twk-body::-webkit-scrollbar{width:8px}
  .twk-body::-webkit-scrollbar-track{background:transparent;margin:2px}
  .twk-body::-webkit-scrollbar-thumb{background:rgba(0,0,0,.15);border-radius:4px;
    border:2px solid transparent;background-clip:content-box}
  .twk-body::-webkit-scrollbar-thumb:hover{background:rgba(0,0,0,.25);
    border:2px solid transparent;background-clip:content-box}
  .twk-row{display:flex;flex-direction:column;gap:5px}
  .twk-row-h{flex-direction:row;align-items:center;justify-content:space-between;gap:10px}
  .twk-lbl{display:flex;justify-content:space-between;align-items:baseline;
    color:rgba(41,38,27,.72)}
  .twk-lbl>span:first-child{font-weight:500}
  .twk-val{color:rgba(41,38,27,.5);font-variant-numeric:tabular-nums}

  .twk-sect{font-size:10px;font-weight:600;letter-spacing:.06em;text-transform:uppercase;
    color:rgba(41,38,27,.45);padding:10px 0 0}
  .twk-sect:first-child{padding-top:0}

  .twk-field{appearance:none;box-sizing:border-box;width:100%;min-width:0;height:26px;padding:0 8px;
    border:.5px solid rgba(0,0,0,.1);border-radius:7px;
    background:rgba(255,255,255,.6);color:inherit;font:inherit;outline:none}
  .twk-field:focus{border-color:rgba(0,0,0,.25);background:rgba(255,255,255,.85)}
  select.twk-field{padding-right:22px;
    background-image:url("data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='10' height='6' viewBox='0 0 10 6'><path fill='rgba(0,0,0,.5)' d='M0 0h10L5 6z'/></svg>");
    background-repeat:no-repeat;background-position:right 8px center}

  .twk-slider{appearance:none;-webkit-appearance:none;width:100%;height:4px;margin:6px 0;
    border-radius:999px;background:rgba(0,0,0,.12);outline:none}
  .twk-slider::-webkit-slider-thumb{-webkit-appearance:none;appearance:none;
    width:14px;height:14px;border-radius:50%;background:#fff;
    border:.5px solid rgba(0,0,0,.12);box-shadow:0 1px 3px rgba(0,0,0,.2);cursor:default}
  .twk-slider::-moz-range-thumb{width:14px;height:14px;border-radius:50%;
    background:#fff;border:.5px solid rgba(0,0,0,.12);box-shadow:0 1px 3px rgba(0,0,0,.2);cursor:default}

  .twk-seg{position:relative;display:flex;padding:2px;border-radius:8px;
    background:rgba(0,0,0,.06);user-select:none}
  .twk-seg-thumb{position:absolute;top:2px;bottom:2px;border-radius:6px;
    background:rgba(255,255,255,.9);box-shadow:0 1px 2px rgba(0,0,0,.12);
    transition:left .15s cubic-bezier(.3,.7,.4,1),width .15s}
  .twk-seg.dragging .twk-seg-thumb{transition:none}
  .twk-seg button{appearance:none;position:relative;z-index:1;flex:1;border:0;
    background:transparent;color:inherit;font:inherit;font-weight:500;min-height:22px;
    border-radius:6px;cursor:default;padding:4px 6px;line-height:1.2;
    overflow-wrap:anywhere}

  .twk-toggle{position:relative;width:32px;height:18px;border:0;border-radius:999px;
    background:rgba(0,0,0,.15);transition:background .15s;cursor:default;padding:0}
  .twk-toggle[data-on="1"]{background:#34c759}
  .twk-toggle i{position:absolute;top:2px;left:2px;width:14px;height:14px;border-radius:50%;
    background:#fff;box-shadow:0 1px 2px rgba(0,0,0,.25);transition:transform .15s}
  .twk-toggle[data-on="1"] i{transform:translateX(14px)}

  .twk-num{display:flex;align-items:center;box-sizing:border-box;min-width:0;height:26px;padding:0 0 0 8px;
    border:.5px solid rgba(0,0,0,.1);border-radius:7px;background:rgba(255,255,255,.6)}
  .twk-num-lbl{font-weight:500;color:rgba(41,38,27,.6);cursor:ew-resize;
    user-select:none;padding-right:8px}
  .twk-num input{flex:1;min-width:0;height:100%;border:0;background:transparent;
    font:inherit;font-variant-numeric:tabular-nums;text-align:right;padding:0 8px 0 0;
    outline:none;color:inherit;-moz-appearance:textfield}
  .twk-num input::-webkit-inner-spin-button,.twk-num input::-webkit-outer-spin-button{
    -webkit-appearance:none;margin:0}
  .twk-num-unit{padding-right:8px;color:rgba(41,38,27,.45)}

  .twk-btn{appearance:none;height:26px;padding:0 12px;border:0;border-radius:7px;
    background:rgba(0,0,0,.78);color:#fff;font:inherit;font-weight:500;cursor:default}
  .twk-btn:hover{background:rgba(0,0,0,.88)}
  .twk-btn.secondary{background:rgba(0,0,0,.06);color:inherit}
  .twk-btn.secondary:hover{background:rgba(0,0,0,.1)}

  .twk-swatch{appearance:none;-webkit-appearance:none;width:56px;height:22px;
    border:.5px solid rgba(0,0,0,.1);border-radius:6px;padding:0;cursor:default;
    background:transparent;flex-shrink:0}
  .twk-swatch::-webkit-color-swatch-wrapper{padding:0}
  .twk-swatch::-webkit-color-swatch{border:0;border-radius:5.5px}
  .twk-swatch::-moz-color-swatch{border:0;border-radius:5.5px}

  .twk-chips{display:flex;gap:6px}
  .twk-chip{position:relative;appearance:none;flex:1;min-width:0;height:46px;
    padding:0;border:0;border-radius:6px;overflow:hidden;cursor:default;
    box-shadow:0 0 0 .5px rgba(0,0,0,.12),0 1px 2px rgba(0,0,0,.06);
    transition:transform .12s cubic-bezier(.3,.7,.4,1),box-shadow .12s}
  .twk-chip:hover{transform:translateY(-1px);
    box-shadow:0 0 0 .5px rgba(0,0,0,.18),0 4px 10px rgba(0,0,0,.12)}
  .twk-chip[data-on="1"]{box-shadow:0 0 0 1.5px rgba(0,0,0,.85),
    0 2px 6px rgba(0,0,0,.15)}
  .twk-chip>span{position:absolute;top:0;bottom:0;right:0;width:34%;
    display:flex;flex-direction:column;box-shadow:-1px 0 0 rgba(0,0,0,.1)}
  .twk-chip>span>i{flex:1;box-shadow:0 -1px 0 rgba(0,0,0,.1)}
  .twk-chip>span>i:first-child{box-shadow:none}
  .twk-chip svg{position:absolute;top:6px;left:6px;width:13px;height:13px;
    filter:drop-shadow(0 1px 1px rgba(0,0,0,.3))}
`;

// ── useTweaks ───────────────────────────────────────────────────────────────
// Single source of truth for tweak values. setTweak persists via the host
// (__edit_mode_set_keys → host rewrites the EDITMODE block on disk).
function useTweaks(defaults) {
  const [values, setValues] = React.useState(defaults);
  // Accepts either setTweak('key', value) or setTweak({ key: value, ... }) so a
  // useState-style call doesn't write a "[object Object]" key into the persisted
  // JSON block.
  const setTweak = React.useCallback((keyOrEdits, val) => {
    const edits = typeof keyOrEdits === 'object' && keyOrEdits !== null ? keyOrEdits : {
      [keyOrEdits]: val
    };
    setValues(prev => ({
      ...prev,
      ...edits
    }));
    window.parent.postMessage({
      type: '__edit_mode_set_keys',
      edits
    }, '*');
    // Same-window signal so in-page listeners (deck-stage rail thumbnails)
    // can react — the parent message only reaches the host, not peers.
    window.dispatchEvent(new CustomEvent('tweakchange', {
      detail: edits
    }));
  }, []);
  return [values, setTweak];
}

// ── TweaksPanel ─────────────────────────────────────────────────────────────
// Floating shell. Registers the protocol listener BEFORE announcing
// availability — if the announce ran first, the host's activate could land
// before our handler exists and the toolbar toggle would silently no-op.
// The close button posts __edit_mode_dismissed so the host's toolbar toggle
// flips off in lockstep; the host echoes __deactivate_edit_mode back which
// is what actually hides the panel.
function TweaksPanel({
  title = 'Tweaks',
  children
}) {
  const [open, setOpen] = React.useState(false);
  const dragRef = React.useRef(null);
  const offsetRef = React.useRef({
    x: 16,
    y: 16
  });
  const PAD = 16;
  const clampToViewport = React.useCallback(() => {
    const panel = dragRef.current;
    if (!panel) return;
    const w = panel.offsetWidth,
      h = panel.offsetHeight;
    const maxRight = Math.max(PAD, window.innerWidth - w - PAD);
    const maxBottom = Math.max(PAD, window.innerHeight - h - PAD);
    offsetRef.current = {
      x: Math.min(maxRight, Math.max(PAD, offsetRef.current.x)),
      y: Math.min(maxBottom, Math.max(PAD, offsetRef.current.y))
    };
    panel.style.right = offsetRef.current.x + 'px';
    panel.style.bottom = offsetRef.current.y + 'px';
  }, []);
  React.useEffect(() => {
    if (!open) return;
    clampToViewport();
    if (typeof ResizeObserver === 'undefined') {
      window.addEventListener('resize', clampToViewport);
      return () => window.removeEventListener('resize', clampToViewport);
    }
    const ro = new ResizeObserver(clampToViewport);
    ro.observe(document.documentElement);
    return () => ro.disconnect();
  }, [open, clampToViewport]);
  React.useEffect(() => {
    const onMsg = e => {
      const t = e?.data?.type;
      if (t === '__activate_edit_mode') setOpen(true);else if (t === '__deactivate_edit_mode') setOpen(false);
    };
    window.addEventListener('message', onMsg);
    window.parent.postMessage({
      type: '__edit_mode_available'
    }, '*');
    return () => window.removeEventListener('message', onMsg);
  }, []);
  const dismiss = () => {
    setOpen(false);
    window.parent.postMessage({
      type: '__edit_mode_dismissed'
    }, '*');
  };
  const onDragStart = e => {
    const panel = dragRef.current;
    if (!panel) return;
    const r = panel.getBoundingClientRect();
    const sx = e.clientX,
      sy = e.clientY;
    const startRight = window.innerWidth - r.right;
    const startBottom = window.innerHeight - r.bottom;
    const move = ev => {
      offsetRef.current = {
        x: startRight - (ev.clientX - sx),
        y: startBottom - (ev.clientY - sy)
      };
      clampToViewport();
    };
    const up = () => {
      window.removeEventListener('mousemove', move);
      window.removeEventListener('mouseup', up);
    };
    window.addEventListener('mousemove', move);
    window.addEventListener('mouseup', up);
  };
  if (!open) return null;
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("style", null, __TWEAKS_STYLE), /*#__PURE__*/React.createElement("div", {
    ref: dragRef,
    className: "twk-panel",
    "data-omelette-chrome": "",
    style: {
      right: offsetRef.current.x,
      bottom: offsetRef.current.y
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-hd",
    onMouseDown: onDragStart
  }, /*#__PURE__*/React.createElement("b", null, title), /*#__PURE__*/React.createElement("button", {
    className: "twk-x",
    "aria-label": "Close tweaks",
    onMouseDown: e => e.stopPropagation(),
    onClick: dismiss
  }, "\u2715")), /*#__PURE__*/React.createElement("div", {
    className: "twk-body"
  }, children)));
}

// ── Layout helpers ──────────────────────────────────────────────────────────

function TweakSection({
  label,
  children
}) {
  return /*#__PURE__*/React.createElement(React.Fragment, null, /*#__PURE__*/React.createElement("div", {
    className: "twk-sect"
  }, label), children);
}
function TweakRow({
  label,
  value,
  children,
  inline = false
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: inline ? 'twk-row twk-row-h' : 'twk-row'
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-lbl"
  }, /*#__PURE__*/React.createElement("span", null, label), value != null && /*#__PURE__*/React.createElement("span", {
    className: "twk-val"
  }, value)), children);
}

// ── Controls ────────────────────────────────────────────────────────────────

function TweakSlider({
  label,
  value,
  min = 0,
  max = 100,
  step = 1,
  unit = '',
  onChange
}) {
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label,
    value: `${value}${unit}`
  }, /*#__PURE__*/React.createElement("input", {
    type: "range",
    className: "twk-slider",
    min: min,
    max: max,
    step: step,
    value: value,
    onChange: e => onChange(Number(e.target.value))
  }));
}
function TweakToggle({
  label,
  value,
  onChange
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "twk-row twk-row-h"
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-lbl"
  }, /*#__PURE__*/React.createElement("span", null, label)), /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: "twk-toggle",
    "data-on": value ? '1' : '0',
    role: "switch",
    "aria-checked": !!value,
    onClick: () => onChange(!value)
  }, /*#__PURE__*/React.createElement("i", null)));
}
function TweakRadio({
  label,
  value,
  options,
  onChange
}) {
  const trackRef = React.useRef(null);
  const [dragging, setDragging] = React.useState(false);
  // The active value is read by pointer-move handlers attached for the lifetime
  // of a drag — ref it so a stale closure doesn't fire onChange for every move.
  const valueRef = React.useRef(value);
  valueRef.current = value;

  // Segments wrap mid-word once per-segment width runs out. The track is
  // ~248px (280 panel − 28 body pad − 4 seg pad), each button loses 12px
  // to its own padding, and 11.5px system-ui averages ~6.3px/char — so 2
  // options fit ~16 chars each, 3 fit ~10. Past that (or >3 options), fall
  // back to a dropdown rather than wrap.
  const labelLen = o => String(typeof o === 'object' ? o.label : o).length;
  const maxLen = options.reduce((m, o) => Math.max(m, labelLen(o)), 0);
  const fitsAsSegments = maxLen <= ({
    2: 16,
    3: 10
  }[options.length] ?? 0);
  if (!fitsAsSegments) {
    // <select> emits strings — map back to the original option value so the
    // fallback stays type-preserving (numbers, booleans) like the segment path.
    const resolve = s => {
      const m = options.find(o => String(typeof o === 'object' ? o.value : o) === s);
      return m === undefined ? s : typeof m === 'object' ? m.value : m;
    };
    return /*#__PURE__*/React.createElement(TweakSelect, {
      label: label,
      value: value,
      options: options,
      onChange: s => onChange(resolve(s))
    });
  }
  const opts = options.map(o => typeof o === 'object' ? o : {
    value: o,
    label: o
  });
  const idx = Math.max(0, opts.findIndex(o => o.value === value));
  const n = opts.length;
  const segAt = clientX => {
    const r = trackRef.current.getBoundingClientRect();
    const inner = r.width - 4;
    const i = Math.floor((clientX - r.left - 2) / inner * n);
    return opts[Math.max(0, Math.min(n - 1, i))].value;
  };
  const onPointerDown = e => {
    setDragging(true);
    const v0 = segAt(e.clientX);
    if (v0 !== valueRef.current) onChange(v0);
    const move = ev => {
      if (!trackRef.current) return;
      const v = segAt(ev.clientX);
      if (v !== valueRef.current) onChange(v);
    };
    const up = () => {
      setDragging(false);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("div", {
    ref: trackRef,
    role: "radiogroup",
    onPointerDown: onPointerDown,
    className: dragging ? 'twk-seg dragging' : 'twk-seg'
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-seg-thumb",
    style: {
      left: `calc(2px + ${idx} * (100% - 4px) / ${n})`,
      width: `calc((100% - 4px) / ${n})`
    }
  }), opts.map(o => /*#__PURE__*/React.createElement("button", {
    key: o.value,
    type: "button",
    role: "radio",
    "aria-checked": o.value === value
  }, o.label))));
}
function TweakSelect({
  label,
  value,
  options,
  onChange
}) {
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("select", {
    className: "twk-field",
    value: value,
    onChange: e => onChange(e.target.value)
  }, options.map(o => {
    const v = typeof o === 'object' ? o.value : o;
    const l = typeof o === 'object' ? o.label : o;
    return /*#__PURE__*/React.createElement("option", {
      key: v,
      value: v
    }, l);
  })));
}
function TweakText({
  label,
  value,
  placeholder,
  onChange
}) {
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("input", {
    className: "twk-field",
    type: "text",
    value: value,
    placeholder: placeholder,
    onChange: e => onChange(e.target.value)
  }));
}
function TweakNumber({
  label,
  value,
  min,
  max,
  step = 1,
  unit = '',
  onChange
}) {
  const clamp = n => {
    if (min != null && n < min) return min;
    if (max != null && n > max) return max;
    return n;
  };
  const startRef = React.useRef({
    x: 0,
    val: 0
  });
  const onScrubStart = e => {
    e.preventDefault();
    startRef.current = {
      x: e.clientX,
      val: value
    };
    const decimals = (String(step).split('.')[1] || '').length;
    const move = ev => {
      const dx = ev.clientX - startRef.current.x;
      const raw = startRef.current.val + dx * step;
      const snapped = Math.round(raw / step) * step;
      onChange(clamp(Number(snapped.toFixed(decimals))));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "twk-num"
  }, /*#__PURE__*/React.createElement("span", {
    className: "twk-num-lbl",
    onPointerDown: onScrubStart
  }, label), /*#__PURE__*/React.createElement("input", {
    type: "number",
    value: value,
    min: min,
    max: max,
    step: step,
    onChange: e => onChange(clamp(Number(e.target.value)))
  }), unit && /*#__PURE__*/React.createElement("span", {
    className: "twk-num-unit"
  }, unit));
}

// Relative-luminance contrast pick — checkmarks drawn over a swatch need to
// read on both #111 and #fafafa without per-option configuration. Hex input
// only (#rgb / #rrggbb); named or rgb()/hsl() colors fall through to "light".
function __twkIsLight(hex) {
  const h = String(hex).replace('#', '');
  const x = h.length === 3 ? h.replace(/./g, c => c + c) : h.padEnd(6, '0');
  const n = parseInt(x.slice(0, 6), 16);
  if (Number.isNaN(n)) return true;
  const r = n >> 16 & 255,
    g = n >> 8 & 255,
    b = n & 255;
  return r * 299 + g * 587 + b * 114 > 148000;
}
const __TwkCheck = ({
  light
}) => /*#__PURE__*/React.createElement("svg", {
  viewBox: "0 0 14 14",
  "aria-hidden": "true"
}, /*#__PURE__*/React.createElement("path", {
  d: "M3 7.2 5.8 10 11 4.2",
  fill: "none",
  strokeWidth: "2.2",
  strokeLinecap: "round",
  strokeLinejoin: "round",
  stroke: light ? 'rgba(0,0,0,.78)' : '#fff'
}));

// TweakColor — curated color/palette picker. Each option is either a single
// hex string or an array of 1-5 hex strings; the card adapts — a lone color
// renders solid, a palette renders colors[0] as the hero (left ~2/3) with the
// rest stacked in a sharp column on the right. onChange emits the
// option in the shape it was passed (string stays string, array stays array).
// Without options it falls back to the native color input for back-compat.
function TweakColor({
  label,
  value,
  options,
  onChange
}) {
  if (!options || !options.length) {
    return /*#__PURE__*/React.createElement("div", {
      className: "twk-row twk-row-h"
    }, /*#__PURE__*/React.createElement("div", {
      className: "twk-lbl"
    }, /*#__PURE__*/React.createElement("span", null, label)), /*#__PURE__*/React.createElement("input", {
      type: "color",
      className: "twk-swatch",
      value: value,
      onChange: e => onChange(e.target.value)
    }));
  }
  // Native <input type=color> emits lowercase hex per the HTML spec, so
  // compare case-insensitively. String() guards JSON.stringify(undefined),
  // which returns the primitive undefined (no .toLowerCase).
  const key = o => String(JSON.stringify(o)).toLowerCase();
  const cur = key(value);
  return /*#__PURE__*/React.createElement(TweakRow, {
    label: label
  }, /*#__PURE__*/React.createElement("div", {
    className: "twk-chips",
    role: "radiogroup"
  }, options.map((o, i) => {
    const colors = Array.isArray(o) ? o : [o];
    const [hero, ...rest] = colors;
    const sup = rest.slice(0, 4);
    const on = key(o) === cur;
    return /*#__PURE__*/React.createElement("button", {
      key: i,
      type: "button",
      className: "twk-chip",
      role: "radio",
      "aria-checked": on,
      "data-on": on ? '1' : '0',
      "aria-label": colors.join(', '),
      title: colors.join(' · '),
      style: {
        background: hero
      },
      onClick: () => onChange(o)
    }, sup.length > 0 && /*#__PURE__*/React.createElement("span", null, sup.map((c, j) => /*#__PURE__*/React.createElement("i", {
      key: j,
      style: {
        background: c
      }
    }))), on && /*#__PURE__*/React.createElement(__TwkCheck, {
      light: __twkIsLight(hero)
    }));
  })));
}
function TweakButton({
  label,
  onClick,
  secondary = false
}) {
  return /*#__PURE__*/React.createElement("button", {
    type: "button",
    className: secondary ? 'twk-btn secondary' : 'twk-btn',
    onClick: onClick
  }, label);
}
Object.assign(window, {
  useTweaks,
  TweaksPanel,
  TweakSection,
  TweakRow,
  TweakSlider,
  TweakToggle,
  TweakRadio,
  TweakSelect,
  TweakText,
  TweakNumber,
  TweakColor,
  TweakButton
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "guidelines/cards/tweaks-panel.jsx", error: String((e && e.message) || e) }); }

// ui_kits/team-hub/calendar-screen.jsx
try { (() => {
// Team Hub UI kit — Calendar screen.
// Games show the opponent's crest (consistent circle, edge-to-edge, no border —
// the Squadi treatment) instead of a plain red dot. Crest size & shape are
// tweakable via CSS vars (--cal-crest-size / --cal-crest-radius) set on .fqd.
const CALDS = window.OlympicFCTeamHubDesignSystem_40e7e1;
const {
  Icon: CIcon
} = CALDS;
const CALD = window.TEAMHUB_DATA;

// June 2026 — Monday-first grid (matches the live app).
const JUNE_WEEKS = [[1, 2, 3, 4, 5, 6, 7], [8, 9, 10, 11, 12, 13, 14], [15, 16, 17, 18, 19, 20, 21], [22, 23, 24, 25, 26, 27, 28], [29, 30, null, null, null, null, null]];
// Game days → opponent crest key (from data.js fixtures).
const GAME_DAYS = {
  6: "ripley-valley",
  13: "oxley-united",
  20: "olympic-red",
  27: "lions-blue"
};
const TRAINING_DAYS = [8, 11, 15, 18, 22, 25, 29];
const SELECTED = 13;
function DayCell({
  d
}) {
  if (d == null) return /*#__PURE__*/React.createElement("div", {
    className: "daycell",
    style: {
      border: "none"
    }
  });
  const crest = GAME_DAYS[d];
  const isTraining = TRAINING_DAYS.includes(d);
  return /*#__PURE__*/React.createElement("div", {
    className: "daycell" + (d === SELECTED ? " sel" : "")
  }, /*#__PURE__*/React.createElement("span", null, d), /*#__PURE__*/React.createElement("div", {
    className: "marker"
  }, crest ? /*#__PURE__*/React.createElement("img", {
    className: "daycrest",
    src: CALD.crests[crest],
    alt: ""
  }) : isTraining ? /*#__PURE__*/React.createElement("span", {
    className: "cdot training"
  }) : null));
}
function CalendarScreen() {
  return /*#__PURE__*/React.createElement("div", {
    className: "wrap"
  }, /*#__PURE__*/React.createElement("button", {
    className: "cal-add"
  }, /*#__PURE__*/React.createElement(CIcon, {
    name: "plus",
    size: 16
  }), " Add training / activity"), /*#__PURE__*/React.createElement("div", {
    className: "card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "calhead"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "mname"
  }, "June"), /*#__PURE__*/React.createElement("div", {
    className: "yr"
  }, "2026 Season")), /*#__PURE__*/React.createElement("div", {
    className: "calnav"
  }, /*#__PURE__*/React.createElement("button", {
    "aria-label": "Previous month"
  }, /*#__PURE__*/React.createElement(CIcon, {
    name: "chevron-left",
    size: 18
  })), /*#__PURE__*/React.createElement("button", {
    "aria-label": "Next month"
  }, /*#__PURE__*/React.createElement(CIcon, {
    name: "chevron-right",
    size: 18
  })))), /*#__PURE__*/React.createElement("div", {
    className: "grid7"
  }, ["M", "T", "W", "T", "F", "S", "S"].map((d, i) => /*#__PURE__*/React.createElement("div", {
    className: "dow",
    key: i
  }, d))), /*#__PURE__*/React.createElement("div", {
    className: "grid7",
    style: {
      marginTop: 2
    }
  }, JUNE_WEEKS.flat().map((d, i) => /*#__PURE__*/React.createElement(DayCell, {
    d: d,
    key: i
  }))), /*#__PURE__*/React.createElement("div", {
    className: "callegend"
  }, /*#__PURE__*/React.createElement("span", null, /*#__PURE__*/React.createElement("i", {
    className: "lgdot game"
  }), " Game"), /*#__PURE__*/React.createElement("span", null, /*#__PURE__*/React.createElement("i", {
    className: "lgdot training"
  }), " Training"), /*#__PURE__*/React.createElement("span", null, /*#__PURE__*/React.createElement("i", {
    className: "lgdot event"
  }), " Event"), /*#__PURE__*/React.createElement("span", null, /*#__PURE__*/React.createElement("i", {
    className: "lgdot birthday"
  }), " Birthday"))), /*#__PURE__*/React.createElement("button", {
    className: "cal-ghost"
  }, /*#__PURE__*/React.createElement(CIcon, {
    name: "download",
    size: 16
  }), " One-off download (.ics) instead"), /*#__PURE__*/React.createElement("div", {
    className: "cal-aghead"
  }, /*#__PURE__*/React.createElement(CIcon, {
    name: "calendar-days",
    size: 15,
    style: {
      color: "var(--pitch)"
    }
  }), /*#__PURE__*/React.createElement("span", {
    className: "disp"
  }, "Sat, 13 June")), /*#__PURE__*/React.createElement("div", {
    className: "calrow"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ctime"
  }, "08:00"), /*#__PURE__*/React.createElement("div", {
    className: "cmid"
  }, /*#__PURE__*/React.createElement("div", {
    className: "ctitle"
  }, "vs Oxley United FC U8 Eagles"), /*#__PURE__*/React.createElement("div", {
    className: "cven"
  }, /*#__PURE__*/React.createElement(CIcon, {
    name: "map-pin",
    size: 12
  }), " J F O'Grady Memorial Park (Olympic FC) \u2013 Field 4C")), /*#__PURE__*/React.createElement("img", {
    className: "crestbig",
    src: CALD.crests["oxley-united"],
    alt: ""
  }), /*#__PURE__*/React.createElement(CIcon, {
    name: "chevron-right",
    size: 18,
    style: {
      color: "var(--muted)",
      flexShrink: 0
    }
  })));
}
Object.assign(window, {
  TeamHubCalendarScreen: CalendarScreen
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/team-hub/calendar-screen.jsx", error: String((e && e.message) || e) }); }

// ui_kits/team-hub/data.js
try { (() => {
// Shared sample data for the Team Hub UI kit — values transcribed from the
// live app (June 2026 season).
window.TEAMHUB_DATA = {
  team: {
    kicker: "Kangaroos K1 Central Hub · U8",
    name: "Olympic FC U8 Kangaroos White",
    sub: "Coach Damien · Asst Cameron",
    crest: "../../assets/olympic-fc-crest.png"
  },
  crests: {
    olympic: "../../assets/olympic-fc-crest.png",
    "springfield-united": "../../assets/crests/springfield-united.png",
    "mfc-kangaroos": "../../assets/crests/mfc-kangaroos.png",
    "lions-orange": "../../assets/crests/lions-orange.png",
    "lions-blue": "../../assets/crests/lions-blue.png",
    "springfield-strikers": "../../assets/crests/springfield-strikers.png",
    "ripley-valley": "../../assets/crests/ripley-valley.png",
    "oxley-united": "../../assets/crests/oxley-united.png",
    "olympic-red": "../../assets/crests/olympic-red.png",
    "st-george": "../../assets/crests/st-george.png"
  },
  next: {
    round: 7,
    ha: "HOME",
    date: "Sat, 13 June",
    time: "08:00",
    opponent: "Oxley United FC U8 Eagles",
    opponentCrest: "oxley-united",
    venue: "J F O'Grady Memorial Park (Olympic FC) – Field 4C",
    countdown: "1d 23h"
  },
  fixtures: [{
    round: 1,
    date: "Sat, 2 May",
    opp: "Springfield United U8 Snipers K1",
    crest: "springfield-united",
    ha: "A",
    venue: "Springfield Central Sports Complex – Field 1F · 08:30",
    us: 3,
    them: 3
  }, {
    round: 2,
    date: "Sat, 9 May",
    opp: "MFC U8 Kangaroos",
    crest: "mfc-kangaroos",
    ha: "H",
    venue: "J F O'Grady Memorial Park – Field 4A · 08:00",
    us: 1,
    them: 3
  }, {
    round: 4,
    date: "Sat, 23 May",
    opp: "Lions FC U8 Orange Kangaroos",
    crest: "lions-orange",
    ha: "A",
    venue: "CJ Greenfield Reserve – Field 3B · 09:20",
    us: 2,
    them: 6
  }, {
    round: 5,
    date: "Sat, 30 May",
    opp: "Springfield United U8 Strikers K2",
    crest: "springfield-strikers",
    ha: "H",
    venue: "J F O'Grady Memorial Park – Field 4A · 08:00",
    us: 0,
    them: 0
  }, {
    round: 6,
    date: "Sat, 6 June",
    opp: "Ripley Valley U8",
    crest: "ripley-valley",
    ha: "A",
    venue: "Ironbark Park (Ripley Valley) – Field 5 · 08:00",
    us: 7,
    them: 0
  }, {
    round: 7,
    date: "Sat, 13 June",
    opp: "Oxley United FC U8 Eagles",
    crest: "oxley-united",
    ha: "H",
    venue: "J F O'Grady Memorial Park – Field 4C · 08:00",
    us: null,
    them: null
  }, {
    round: 8,
    date: "Sat, 20 June",
    opp: "Olympic FC U8 Kangaroos RED",
    crest: "olympic-red",
    ha: "A",
    venue: "J F O'Grady Memorial Park – Field 4C · 08:00",
    us: null,
    them: null
  }, {
    round: 9,
    date: "Sat, 27 June",
    opp: "Lions FC U8 Blue Kangaroos",
    crest: "lions-blue",
    ha: "H",
    venue: "J F O'Grady Memorial Park – Field 4A · 08:00",
    us: null,
    them: null
  }, {
    round: 10,
    date: "Sat, 18 July",
    opp: "Springfield United U8 Snipers K1",
    crest: "springfield-united",
    ha: "H",
    venue: "J F O'Grady Memorial Park – Field 4C · 08:00",
    us: null,
    them: null
  }],
  stats: {
    won: 1,
    drew: 2,
    lost: 2,
    pts: 5,
    played: 5,
    gf: 13,
    ga: 12,
    diff: "+1",
    form: ["D", "L", "L", "D", "W"]
  },
  duties: {
    fruit: null,
    gk: null,
    round: "Round 7"
  },
  week: [{
    day: "THU",
    num: 11,
    title: "Training",
    meta: "16:30 · JF O'Grady",
    kind: "training",
    replies: "0 in · 0 out · 10 no reply"
  }, {
    day: "SAT",
    num: 13,
    title: "vs Oxley United FC U8 Eagles",
    meta: "08:00 · J F O'Grady Memorial Park – Field 4C",
    kind: "game",
    replies: "1 in · 0 out · 9 no reply"
  }, {
    day: "MON",
    num: 15,
    title: "Training",
    meta: "16:30 · JF O'Grady",
    kind: "training",
    replies: "0 in · 0 out · 10 no reply"
  }],
  birthdays: [{
    name: "Levi H. turns 8",
    date: "Fri, 24 July"
  }, {
    name: "Spencer M. turns 8",
    date: "Sun, 30 Aug"
  }],
  squad: [{
    num: 2,
    name: "Hamish L.",
    pos: "MID",
    g: 0,
    a: 0
  }, {
    num: 3,
    name: "Elias P.",
    pos: "MID",
    g: 0,
    a: 0
  }, {
    num: 5,
    name: "Alfred D.",
    pos: "DEF",
    g: 0,
    a: 0
  }, {
    num: 6,
    name: "Levi H.",
    pos: "MID",
    g: 1,
    a: 0
  }, {
    num: 7,
    name: "Spencer M.",
    pos: "GK",
    g: 0,
    a: 0
  }, {
    num: 8,
    name: "Henry P.",
    pos: "MID",
    g: 2,
    a: 0
  }, {
    num: 9,
    name: "Oliver O.",
    pos: "MID",
    g: 1,
    a: 0
  }, {
    num: 12,
    name: "Riyon H.",
    pos: "MID",
    g: 0,
    a: 0
  }, {
    num: 14,
    name: "Leonardo G.",
    pos: "FWD",
    g: 2,
    a: 0
  }, {
    num: 16,
    name: "Asher W.",
    pos: "MID",
    g: 0,
    a: 0
  }],
  staff: [{
    role: "Head coach",
    name: "Damien"
  }, {
    role: "Assistant coach",
    name: "Cameron"
  }],
  askChips: ["When and where is our next game?", "What are this season's match focuses?", "How long are the halves at U8?", "What's the wet weather / cancellation policy?"]
};
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/team-hub/data.js", error: String((e && e.message) || e) }); }

// ui_kits/team-hub/home-screen.jsx
try { (() => {
// Team Hub UI kit — screens (faithful recreation of the live app).
// Loaded as a babel script; shares via window. Reads DS components from the
// compiled bundle namespace.
const DS = window.OlympicFCTeamHubDesignSystem_40e7e1;
const {
  Icon,
  StatTile,
  FormPips,
  PositionTag,
  HomeAwayTag,
  Chip
} = DS;
const D = window.TEAMHUB_DATA;
function Head() {
  return /*#__PURE__*/React.createElement("div", {
    className: "head"
  }, /*#__PURE__*/React.createElement("div", {
    className: "htop"
  }, /*#__PURE__*/React.createElement("img", {
    className: "hlogo",
    src: D.team.crest,
    alt: ""
  }), /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "kicker"
  }, D.team.kicker), /*#__PURE__*/React.createElement("div", {
    className: "tname"
  }, D.team.name), /*#__PURE__*/React.createElement("div", {
    className: "sub"
  }, D.team.sub))), /*#__PURE__*/React.createElement("button", {
    className: "coachbtn"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "shield-check",
    size: 13
  }), " View"));
}
function Hero() {
  const n = D.next;
  return /*#__PURE__*/React.createElement("div", {
    className: "hero"
  }, /*#__PURE__*/React.createElement("div", {
    className: "topline"
  }, /*#__PURE__*/React.createElement("span", {
    className: "ha"
  }, n.ha, " \xB7 ROUND ", n.round), /*#__PURE__*/React.createElement("span", {
    className: "cd"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "clock",
    size: 12
  }), " ", n.countdown)), /*#__PURE__*/React.createElement("div", {
    className: "matchup"
  }, /*#__PURE__*/React.createElement("div", {
    className: "side"
  }, /*#__PURE__*/React.createElement("div", {
    className: "nm"
  }, D.team.name)), /*#__PURE__*/React.createElement("div", {
    className: "vs"
  }, "vs"), /*#__PURE__*/React.createElement("div", {
    className: "side"
  }, /*#__PURE__*/React.createElement("div", {
    className: "nm"
  }, n.opponent))), /*#__PURE__*/React.createElement("div", {
    className: "meta"
  }, /*#__PURE__*/React.createElement("span", null, /*#__PURE__*/React.createElement(Icon, {
    name: "calendar",
    size: 12
  }), " ", n.date, " \xB7 ", n.time), /*#__PURE__*/React.createElement("span", null, /*#__PURE__*/React.createElement(Icon, {
    name: "map-pin",
    size: 12
  }), " ", n.venue)));
}
function Duty({
  kind,
  icon,
  label,
  who,
  round
}) {
  return /*#__PURE__*/React.createElement("div", {
    className: "duty " + kind
  }, /*#__PURE__*/React.createElement("div", {
    className: "ic"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: icon,
    size: 17
  })), /*#__PURE__*/React.createElement("div", {
    className: "label"
  }, label), /*#__PURE__*/React.createElement("div", {
    className: "who"
  }, who || "—"), /*#__PURE__*/React.createElement("div", {
    className: "rnd"
  }, round));
}
function HomeScreen() {
  const s = D.stats;
  return /*#__PURE__*/React.createElement("div", {
    className: "wrap"
  }, /*#__PURE__*/React.createElement(Hero, null), /*#__PURE__*/React.createElement("div", {
    className: "duties"
  }, /*#__PURE__*/React.createElement(Duty, {
    kind: "fruit",
    icon: "apple",
    label: "Fruit duty",
    who: D.duties.fruit,
    round: D.duties.round
  }), /*#__PURE__*/React.createElement(Duty, {
    kind: "gk",
    icon: "shield-check",
    label: "In goal",
    who: D.duties.gk,
    round: D.duties.round
  })), /*#__PURE__*/React.createElement("div", {
    className: "card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "label",
    style: {
      marginBottom: 8
    }
  }, "Who's playing?"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700,
      fontSize: 16
    }
  }, "Round 7 vs Oxley United FC U8 Eagles"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 12,
      color: "var(--muted)",
      margin: "4px 0 10px"
    }
  }, D.next.date, " \xB7 ", D.next.time, " \xB7 ", D.next.venue), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: 8,
      flexWrap: "wrap"
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      background: "var(--win-tint)",
      color: "var(--win)",
      borderRadius: 999,
      padding: "6px 12px",
      fontSize: 12,
      fontWeight: 800,
      display: "inline-flex",
      alignItems: "center",
      gap: 5
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "check",
    size: 12
  }), " 1 in"), /*#__PURE__*/React.createElement("span", {
    style: {
      background: "var(--red-tint)",
      color: "var(--red)",
      borderRadius: 999,
      padding: "6px 12px",
      fontSize: 12,
      fontWeight: 800,
      display: "inline-flex",
      alignItems: "center",
      gap: 5
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "x",
    size: 12
  }), " 0 out"), /*#__PURE__*/React.createElement("span", {
    style: {
      background: "var(--soft)",
      color: "var(--muted)",
      borderRadius: 999,
      padding: "6px 12px",
      fontSize: 12,
      fontWeight: 800
    }
  }, "9 no reply")), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 12,
      color: "var(--muted)",
      marginTop: 10
    }
  }, "Tap to mark your player in or out.")), /*#__PURE__*/React.createElement("div", {
    className: "card",
    style: {
      paddingTop: 12,
      paddingBottom: 6
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "label"
  }, "Next 7 days"), D.week.map((w, i) => /*#__PURE__*/React.createElement("div", {
    className: "agitem",
    key: i
  }, /*#__PURE__*/React.createElement("div", {
    className: "dayb"
  }, /*#__PURE__*/React.createElement("div", {
    className: "dw"
  }, w.day), /*#__PURE__*/React.createElement("div", {
    className: "dn"
  }, w.num)), /*#__PURE__*/React.createElement("div", {
    className: "kic " + w.kind
  }, /*#__PURE__*/React.createElement(Icon, {
    name: w.kind === "game" ? "trophy" : "clipboard-list",
    size: 17
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1,
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700,
      fontSize: 14.5,
      whiteSpace: "nowrap",
      overflow: "hidden",
      textOverflow: "ellipsis"
    }
  }, w.title), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 11.5,
      color: "var(--muted)",
      marginTop: 1
    }
  }, w.meta), /*#__PURE__*/React.createElement("div", {
    className: "replies"
  }, w.replies)), /*#__PURE__*/React.createElement(Icon, {
    name: "chevron-right",
    size: 16,
    style: {
      color: "var(--muted)",
      flexShrink: 0
    }
  })))), /*#__PURE__*/React.createElement("div", {
    className: "card",
    style: {
      paddingTop: 12,
      paddingBottom: 6
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "label"
  }, "Upcoming birthdays"), D.birthdays.map((b, i) => /*#__PURE__*/React.createElement("div", {
    className: "agitem",
    key: i
  }, /*#__PURE__*/React.createElement("div", {
    className: "kic training"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "cake",
    size: 17
  })), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700,
      fontSize: 14.5
    }
  }, b.name), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 11.5,
      color: "var(--muted)"
    }
  }, b.date))))), /*#__PURE__*/React.createElement("div", {
    className: "card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "label",
    style: {
      marginBottom: 10
    }
  }, "Season so far"), /*#__PURE__*/React.createElement("div", {
    className: "statgrid"
  }, /*#__PURE__*/React.createElement(StatTile, {
    value: s.won,
    label: "Won"
  }), /*#__PURE__*/React.createElement(StatTile, {
    value: s.drew,
    label: "Drew"
  }), /*#__PURE__*/React.createElement(StatTile, {
    value: s.lost,
    label: "Lost"
  }), /*#__PURE__*/React.createElement(StatTile, {
    value: s.pts,
    label: "PTS"
  })), /*#__PURE__*/React.createElement("div", {
    className: "statgrid",
    style: {
      marginTop: 8
    }
  }, /*#__PURE__*/React.createElement(StatTile, {
    value: s.played,
    label: "Played"
  }), /*#__PURE__*/React.createElement(StatTile, {
    value: s.gf,
    label: "For"
  }), /*#__PURE__*/React.createElement(StatTile, {
    value: s.ga,
    label: "Against"
  }), /*#__PURE__*/React.createElement(StatTile, {
    value: s.diff,
    label: "Diff"
  })), /*#__PURE__*/React.createElement("div", {
    className: "label",
    style: {
      marginTop: 12
    }
  }, "Recent form"), /*#__PURE__*/React.createElement("div", {
    className: "form"
  }, /*#__PURE__*/React.createElement(FormPips, {
    form: s.form
  }))), /*#__PURE__*/React.createElement("div", {
    className: "card",
    style: {
      display: "flex",
      alignItems: "center",
      gap: 13
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      width: 42,
      height: 42,
      borderRadius: 12,
      background: "var(--amber-tint)",
      color: "var(--amber)",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      flexShrink: 0
    }
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "trophy",
    size: 20
  })), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "label"
  }, "Top scorer"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 800,
      fontSize: 16
    }
  }, "Leonardo G."), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 11.5,
      color: "var(--muted)"
    }
  }, "#14 \xB7 FWD")), /*#__PURE__*/React.createElement("div", {
    style: {
      textAlign: "right"
    }
  }, /*#__PURE__*/React.createElement("span", {
    className: "disp",
    style: {
      fontSize: 28,
      lineHeight: 1
    }
  }, "2"), /*#__PURE__*/React.createElement("span", {
    style: {
      fontSize: 10,
      fontWeight: 700,
      letterSpacing: ".08em",
      color: "var(--muted)",
      marginLeft: 4
    }
  }, "GOALS"))), /*#__PURE__*/React.createElement("a", {
    className: "wabtn",
    href: "#"
  }, /*#__PURE__*/React.createElement(Icon, {
    name: "send",
    size: 16
  }), " Team WhatsApp group"));
}
Object.assign(window, {
  TeamHubHead: Head,
  TeamHubHomeScreen: HomeScreen
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/team-hub/home-screen.jsx", error: String((e && e.message) || e) }); }

// ui_kits/team-hub/screens.jsx
try { (() => {
// Team Hub UI kit — Results, Squad and Ask screens (faithful recreation).
const DS2 = window.OlympicFCTeamHubDesignSystem_40e7e1;
const {
  Icon: KIcon,
  PositionTag: KPos,
  HomeAwayTag: KHA,
  Button: KButton
} = DS2;
const KD = window.TEAMHUB_DATA;
function ResultsScreen() {
  return /*#__PURE__*/React.createElement("div", {
    className: "wrap"
  }, /*#__PURE__*/React.createElement("div", {
    className: "card",
    style: {
      paddingTop: 8,
      paddingBottom: 6
    }
  }, KD.fixtures.map(f => {
    const played = f.us != null;
    const cls = !played ? "" : f.us > f.them ? "score-w" : f.us < f.them ? "score-l" : "score-d";
    return /*#__PURE__*/React.createElement("div", {
      className: "fx",
      key: f.round
    }, /*#__PURE__*/React.createElement("div", {
      className: "rd"
    }, /*#__PURE__*/React.createElement("div", {
      className: "r"
    }, f.round), /*#__PURE__*/React.createElement("div", {
      className: "dt"
    }, f.date)), /*#__PURE__*/React.createElement("img", {
      className: "crest",
      src: KD.crests[f.crest],
      alt: ""
    }), /*#__PURE__*/React.createElement("div", {
      className: "mid"
    }, /*#__PURE__*/React.createElement("div", {
      className: "opp"
    }, f.opp, " ", /*#__PURE__*/React.createElement(KHA, {
      ha: f.ha
    })), /*#__PURE__*/React.createElement("div", {
      className: "ven"
    }, /*#__PURE__*/React.createElement(KIcon, {
      name: "map-pin",
      size: 11
    }), " ", f.venue)), /*#__PURE__*/React.createElement("div", {
      className: "res"
    }, played ? /*#__PURE__*/React.createElement("span", {
      className: "score " + cls
    }, f.us, "-", f.them) : /*#__PURE__*/React.createElement("span", {
      className: "upc"
    }, "Upcoming")));
  })));
}
function SquadScreen() {
  return /*#__PURE__*/React.createElement("div", {
    className: "wrap"
  }, /*#__PURE__*/React.createElement("div", {
    className: "card",
    style: {
      paddingTop: 12,
      paddingBottom: 6
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "label"
  }, "Team staff"), KD.staff.map(s => /*#__PURE__*/React.createElement("div", {
    className: "staffrow",
    key: s.role
  }, /*#__PURE__*/React.createElement("div", {
    className: "savatar"
  }, s.name[0]), /*#__PURE__*/React.createElement("div", {
    style: {
      flex: 1
    }
  }, /*#__PURE__*/React.createElement("div", {
    className: "staffrole"
  }, s.role), /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700,
      fontSize: 16
    }
  }, s.name)), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("span", {
    style: {
      background: "var(--whatsapp)",
      color: "#fff",
      borderRadius: 999,
      padding: "7px 13px",
      fontSize: 12,
      fontWeight: 700,
      display: "inline-flex",
      alignItems: "center",
      gap: 5
    }
  }, /*#__PURE__*/React.createElement(KIcon, {
    name: "send",
    size: 12
  }), " WhatsApp"))))), /*#__PURE__*/React.createElement("div", {
    className: "card",
    style: {
      paddingTop: 6,
      paddingBottom: 6
    }
  }, KD.squad.map(p => /*#__PURE__*/React.createElement("div", {
    className: "pcard",
    key: p.num
  }, /*#__PURE__*/React.createElement("div", {
    className: "pnum"
  }, p.num), /*#__PURE__*/React.createElement("div", {
    style: {
      minWidth: 0
    }
  }, /*#__PURE__*/React.createElement("div", {
    style: {
      fontWeight: 700,
      fontSize: 15
    }
  }, p.name), /*#__PURE__*/React.createElement("div", {
    style: {
      marginTop: 3
    }
  }, /*#__PURE__*/React.createElement(KPos, {
    pos: p.pos
  }))), /*#__PURE__*/React.createElement("div", {
    className: "pstat"
  }, /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "v"
  }, p.g), /*#__PURE__*/React.createElement("div", {
    className: "l"
  }, "G")), /*#__PURE__*/React.createElement("div", null, /*#__PURE__*/React.createElement("div", {
    className: "v"
  }, p.a), /*#__PURE__*/React.createElement("div", {
    className: "l"
  }, "A")))))));
}
function AskScreen() {
  const [msgs, setMsgs] = React.useState([]);
  const [q, setQ] = React.useState("");
  const send = text => {
    const t = (text || q).trim();
    if (!t) return;
    setMsgs(m => [...m, {
      who: "you",
      text: t
    }, {
      who: "bot",
      text: "Our next game is Round 7 vs Oxley United FC U8 Eagles — Sat, 13 June at 08:00, J F O'Grady Memorial Park (Olympic FC), Field 4C."
    }]);
    setQ("");
  };
  return /*#__PURE__*/React.createElement("div", {
    className: "wrap"
  }, /*#__PURE__*/React.createElement("div", {
    className: "card"
  }, /*#__PURE__*/React.createElement("div", {
    className: "label",
    style: {
      display: "flex",
      alignItems: "center",
      gap: 7
    }
  }, /*#__PURE__*/React.createElement(KIcon, {
    name: "sparkles",
    size: 13,
    style: {
      color: "var(--pitch)"
    }
  }), " Ask the team assistant"), /*#__PURE__*/React.createElement("div", {
    style: {
      fontSize: 13.5,
      color: "var(--muted)",
      lineHeight: 1.5,
      marginTop: 6
    }
  }, "Answers come from the team's documents (6 loaded) plus our live fixtures, squad and focuses. It won't make up rules.")), /*#__PURE__*/React.createElement("div", {
    style: {
      marginBottom: 4
    }
  }, KD.askChips.map(c => /*#__PURE__*/React.createElement("button", {
    className: "askchip",
    key: c,
    onClick: () => send(c)
  }, c))), msgs.length > 0 && /*#__PURE__*/React.createElement("div", {
    style: {
      margin: "10px 0"
    }
  }, msgs.map((m, i) => /*#__PURE__*/React.createElement("div", {
    key: i,
    className: "askmsg " + m.who
  }, m.text))), /*#__PURE__*/React.createElement("div", {
    style: {
      display: "flex",
      gap: 8
    }
  }, /*#__PURE__*/React.createElement("input", {
    value: q,
    onChange: e => setQ(e.target.value),
    onKeyDown: e => e.key === "Enter" && send(),
    placeholder: "Ask a question\u2026",
    style: {
      flex: 1,
      border: "1px solid var(--line)",
      borderRadius: 11,
      padding: "12px 13px",
      fontSize: 15,
      fontFamily: "inherit",
      background: "#fff",
      color: "var(--ink)",
      outline: "none"
    }
  }), /*#__PURE__*/React.createElement("button", {
    onClick: () => send(),
    style: {
      background: "var(--pitch)",
      border: "none",
      borderRadius: 12,
      width: 52,
      color: "#fff",
      display: "flex",
      alignItems: "center",
      justifyContent: "center",
      cursor: "pointer"
    }
  }, /*#__PURE__*/React.createElement(KIcon, {
    name: "send",
    size: 17
  }))));
}
Object.assign(window, {
  TeamHubResultsScreen: ResultsScreen,
  TeamHubSquadScreen: SquadScreen,
  TeamHubAskScreen: AskScreen
});
})(); } catch (e) { __ds_ns.__errors.push({ path: "ui_kits/team-hub/screens.jsx", error: String((e && e.message) || e) }); }

__ds_ns.Button = __ds_scope.Button;

__ds_ns.Card = __ds_scope.Card;

__ds_ns.FormPips = __ds_scope.FormPips;

__ds_ns.HomeAwayTag = __ds_scope.HomeAwayTag;

__ds_ns.Icon = __ds_scope.Icon;

__ds_ns.PositionTag = __ds_scope.PositionTag;

__ds_ns.StatTile = __ds_scope.StatTile;

__ds_ns.Unassigned = __ds_scope.Unassigned;

__ds_ns.Chip = __ds_scope.Chip;

__ds_ns.Input = __ds_scope.Input;

__ds_ns.Segmented = __ds_scope.Segmented;

__ds_ns.DutyCard = __ds_scope.DutyCard;

__ds_ns.MatchRow = __ds_scope.MatchRow;

__ds_ns.ScoreboardHero = __ds_scope.ScoreboardHero;

__ds_ns.AppHeader = __ds_scope.AppHeader;

__ds_ns.BottomNav = __ds_scope.BottomNav;

})();
