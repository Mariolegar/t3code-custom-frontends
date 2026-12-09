// Marca visible para comprobar que la app cargó el frontend custom y no el incluido.
export function CustomFrontendBadge() {
  return (
    <div
      data-custom-frontend-badge
      style={{
        position: "fixed",
        right: 12,
        bottom: 12,
        zIndex: 2147483647,
        pointerEvents: "none",
        padding: "2px 8px",
        borderRadius: 999,
        font: "600 11px/18px system-ui, sans-serif",
        color: "#fff",
        background: "#7c3aed",
        opacity: 0.85,
      }}
    >
      Frontend custom
    </div>
  );
}
