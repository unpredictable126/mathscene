// Component registry and shared helpers for evaluating numeric refs and binding SVG drag.

import { evalAst } from '../core/expr.mjs';

export const MS_COMPONENTS = {};

export function msEvalRef(ref, scope) {
  if (!ref) return NaN;
  if (ref.kind === 'num') return ref.value;
  return evalAst(ref.ast, scope);
}

export function msRefParamName(ref) {
  if (!ref || ref.kind !== 'expr') return null;
  if (ref.ast && ref.ast.type === 'var') return ref.ast.name;
  return null;
}

export function msBindHorizontalDrag(svg, getMap, onValue, clampMin, clampMax) {
  let dragging = false;
  let pointerId = null;

  function updateFromClientX(clientX) {
    const map = getMap();
    if (!map) return;
    const rect = svg.getBoundingClientRect();
    const raw = map.invX(clientX - rect.left);
    const clamped = Math.max(clampMin(), Math.min(clampMax(), raw));
    onValue(clamped);
  }

  svg.addEventListener('pointerdown', e => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    dragging = true;
    pointerId = e.pointerId;
    svg.classList.add('dragging');
    try { svg.setPointerCapture(pointerId); } catch {}
    updateFromClientX(e.clientX);
    e.preventDefault();
  });

  svg.addEventListener('pointermove', e => {
    if (!dragging) return;
    updateFromClientX(e.clientX);
  });

  function stop(e) {
    if (!dragging) return;
    dragging = false;
    svg.classList.remove('dragging');
    try { if (pointerId !== null) svg.releasePointerCapture(pointerId); } catch {}
    pointerId = null;
    if (e && e.cancelable) e.preventDefault();
  }

  svg.addEventListener('pointerup', stop);
  svg.addEventListener('pointercancel', stop);
}
