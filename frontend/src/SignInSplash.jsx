/*
 * Shown on the red panel right after sign in, until the desk is ready.
 * The three facets of the Kapital Bank mark slide in from their own sides and
 * lock, a short line draws beneath, then the greeting fades up.
 */
const SignInSplash = ({ hello, name, sub }) => (
  <div className="splash" role="status">
    <svg className="splash-mark" viewBox="-1 -1 34 34" aria-hidden="true">
      <path className="facet f-left" d="M0 .5 15.5 16 0 31.5Z" />
      <path className="facet f-top" d="M1.5 0h30l-15 15Z" />
      <path className="facet f-bottom" d="M1.5 32h30l-15-15Z" />
    </svg>
    <span className="splash-line" aria-hidden="true"><i /></span>
    <p className="splash-hello">{name ? `${hello}, ${name}` : hello}</p>
    <p className="splash-sub">{sub}</p>
  </div>
);

export default SignInSplash;
