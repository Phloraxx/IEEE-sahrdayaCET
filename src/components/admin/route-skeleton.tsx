export function RouteSkeleton() {
  return (
    <div aria-hidden="true" className="desk-skeleton">
      <div />
      <div />
      {Array.from({ length: 6 }, (_, i) => (
        <div key={i} />
      ))}
    </div>
  );
}
