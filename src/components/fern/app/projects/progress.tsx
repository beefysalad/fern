/** How much of something is done, as a bar and in words. */
export function Progress({ done, total, unit }: { done: number; total: number; unit: string }) {
  return (
    <span className="tk-prog">
      <span className="tk-meter" aria-hidden="true"><i style={{ width: `${total ? (100 * done) / total : 0}%` }} /></span>
      {done} of {total} {unit}
    </span>
  );
}
