export function dismissOverlay(
  element: HTMLElement | null,
  dismiss: () => void,
) {
  if (!element) {
    dismiss();
    return;
  }
  if (element.dataset.closing === "true") return;
  element.dataset.closing = "true";
  element.inert = true;
  // Keep the dialog in place until its exit animation finishes. Reduced motion has no animation.
  const animations = element.getAnimations();
  if (!animations.length) {
    dismiss();
    return;
  }
  void Promise.allSettled(
    animations.map((animation) => animation.finished),
  ).then(() => {
    if (element.isConnected && element.dataset.closing === "true") dismiss();
  });
}
