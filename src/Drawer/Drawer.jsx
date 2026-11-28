import { useId, useState } from 'react';
import './Drawer.css';

// a panel that slides up from the bottom, with a protruding tab
export default function Drawer({ label, arrowColor, children }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div
      className={open ? 'drawer drawer--open' : 'drawer'}
      // pressing the panel must not create a swirl in the background
      onPointerDown={(event) => event.stopPropagation()}
    >
      <button
        type="button"
        className="drawer__handle"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={label}
        onClick={() => setOpen((current) => !current)}
      >
        <span
          className="drawer__arrow"
          style={{ color: arrowColor }}
          aria-hidden="true"
        />
      </button>
      {/* inert keeps keyboard focus out of the hidden panel */}
      <div id={panelId} className="drawer__panel" inert={!open}>
        {children}
      </div>
    </div>
  );
}
