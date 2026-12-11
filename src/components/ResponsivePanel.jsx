import { useLayoutEffect, useRef } from 'react';

export default function ResponsivePanel({
  compact, open, onClose, label, as: DesktopElement = 'div', className, children, ...props
}) {
  const ref = useRef(null);

  useLayoutEffect(() => {
    if (!compact || !open) return;
    const dialog = ref.current;
    dialog.showModal();
    return () => dialog.close();
  }, [compact, open]);

  if (!compact) {
    return <DesktopElement className={className} aria-label={label} {...props}>{children}</DesktopElement>;
  }

  return (
    <dialog
      ref={ref}
      className={`${className} mobile-panel`}
      aria-label={label}
      onCancel={event => {
        event.preventDefault();
        onClose();
      }}
      onClick={event => {
        if (event.target !== event.currentTarget) return;
        const { left, right, top, bottom } = event.currentTarget.getBoundingClientRect();
        if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) {
          onClose();
        }
      }}
      {...props}
    >
      {children}
    </dialog>
  );
}
