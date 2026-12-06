"use client";
import { useEffect, useReducer, useRef } from "react";

// What the design canvas's components run on, so their own logic runs here
// unchanged (components/site/phones, carried over by scripts/public-site/convert.mjs).
// It does what the canvas's runtime does for a `class Component extends DCLogic`:
//   - one instance per component on the page, made with its props;
//   - this.props is the latest props; this.state starts {} and setState merges
//     into it at once (an object, or a function of the state), then redraws;
//   - componentDidMount, componentDidUpdate(prevProps) and componentWillUnmount
//     are called when React mounts, updates and removes the component;
//   - the template sees the props and renderVals() as one set of values.
export class DCLogic {
  constructor(props) {
    this.props = props;
    this.state = {};
  }
  renderVals() { return {}; }
  componentDidMount() {}
  componentDidUpdate() {}
  componentWillUnmount() {}
  setState() {}
}

export function useDCLogic(Logic, props) {
  const [, redraw] = useReducer((n) => n + 1, 0);
  const made = useRef(null);
  const after = useRef([]);
  if (!made.current) {
    const logic = new Logic(props);
    logic.state = logic.state || {};
    logic.setState = (patch, done) => {
      const next = typeof patch === "function" ? patch(logic.state) : patch;
      logic.state = { ...logic.state, ...(next || {}) };
      if (done) after.current.push(done);
      redraw();
    };
    made.current = logic;
  }
  const logic = made.current;
  const prev = useRef(null);
  logic.props = props;

  useEffect(() => {
    logic.componentDidMount();
    return () => logic.componentWillUnmount();
  }, [logic]);
  useEffect(() => {
    if (prev.current) logic.componentDidUpdate(prev.current);
    prev.current = props;
    const done = after.current.splice(0);
    for (const fn of done) fn();
  });

  return { ...props, ...(logic.renderVals() || {}) };
}
