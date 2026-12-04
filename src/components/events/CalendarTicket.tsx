import { useEffect, useRef } from "react";
interface CalendarTicketProps {
  year: string;
}

const BARS = [2, 1, 3, 1, 2, 1, 1, 3, 2, 1, 3, 1, 2, 1];

/** Section 01 when the calendar is quiet: the season card becomes a ticket.
 *  The dark stub is the project-request ticket the design grew out of; the
 *  grey one in front is the branch's season pass. */
export function CalendarTicket({ year }: CalendarTicketProps) {
  const stackRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const stack = stackRef.current;
    if (!stack) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;

    const finePointer = window.matchMedia("(pointer: fine)").matches;
    let tx = 0;
    let ty = 0;
    let cx = 0;
    let cy = 0;
    let engaged = false;
    let pressAt = 0;
    let startX = 0;
    let startY = 0;
    let wasEngaged = false;

    const setEngaged = (next: boolean) => {
      engaged = next;
      stack.classList.toggle("is-engaged", next);
    };

    const onEnter = () => {
      if (finePointer) setEngaged(true);
    };
    const onLeave = () => {
      if (finePointer) setEngaged(false);
    };
    const onMove = (event: PointerEvent) => {
      tx = (event.clientX / window.innerWidth - 0.5) * 2 * 16;
      ty = (event.clientY / window.innerHeight - 0.5) * 2 * 11;
    };

    /* Touch has no hover: pressing tucks the stack, a tap toggles it, and
       dragging lets it trail the finger with the same weight as the desktop
       cursor. A quick tap while expanded collapses; a quick tap while
       collapsed expands again. */
    const onDown = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      pressAt = performance.now();
      startX = event.clientX;
      startY = event.clientY;
      wasEngaged = engaged;
      setEngaged(true);
    };
    const onUp = (event: PointerEvent) => {
      if (event.pointerType === "mouse") return;
      const quick =
        performance.now() - pressAt < 320 &&
        Math.hypot(event.clientX - startX, event.clientY - startY) < 12;
      setEngaged(quick && !wasEngaged);
      tx = 0;
      ty = 0;
    };
    const onCancel = () => {
      setEngaged(false);
      tx = 0;
      ty = 0;
    };

    stack.addEventListener("pointerenter", onEnter);
    stack.addEventListener("pointerleave", onLeave);
    stack.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove, { passive: true });
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onCancel);

    let frame = 0;
    const tick = () => {
      cx += (tx - cx) * 0.06;
      cy += (ty - cy) * 0.06;
      const rotation = engaged ? 0 : cx * 0.12;
      stack.style.transform = `translate(${cx.toFixed(2)}px, ${cy.toFixed(2)}px) rotate(${rotation.toFixed(2)}deg)`;
      frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);

    /* On touch, show the tuck/expand once when the ticket first comes into
       view, so the interaction is discoverable without extra copy. */
    const hintTimers: number[] = [];
    let observer: IntersectionObserver | null = null;
    if (!finePointer) {
      observer = new IntersectionObserver(
        (entries) => {
          if (!entries.some((entry) => entry.isIntersecting)) return;
          observer?.disconnect();
          observer = null;
          hintTimers.push(
            window.setTimeout(() => {
              if (engaged) return;
              stack.classList.add("is-engaged");
              hintTimers.push(
                window.setTimeout(() => {
                  if (!engaged) stack.classList.remove("is-engaged");
                }, 900),
              );
            }, 900),
          );
        },
        { threshold: 0.6 },
      );
      observer.observe(stack);
    }

    return () => {
      cancelAnimationFrame(frame);
      observer?.disconnect();
      hintTimers.forEach((id) => window.clearTimeout(id));
      stack.classList.remove("is-engaged");
      stack.removeEventListener("pointerenter", onEnter);
      stack.removeEventListener("pointerleave", onLeave);
      stack.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onCancel);
      stack.style.transform = "";
    };
  }, []);

  return (
    <div className="calendar-ticket-wrap">
      <div ref={stackRef} className="calendar-ticket-stack">
        <div className="calendar-ticket-layer calendar-ticket-layer--back">
          <article className="calendar-ticket calendar-ticket--back" aria-label="Project request ticket">
            <img src="/project-ticket-art.svg" alt="" aria-hidden="true" className="calendar-ticket-art" />
            <span className="calendar-ticket-perforation" aria-hidden="true" />
            <span className="calendar-ticket-notch calendar-ticket-notch--back-top" aria-hidden="true" />
            <span className="calendar-ticket-notch calendar-ticket-notch--back-bottom" aria-hidden="true" />
            <div className="calendar-ticket-stub calendar-ticket-stub--back">
              <div className="calendar-ticket-field calendar-ticket-field--request">
                <span className="calendar-ticket-eyebrow">Request</span>
                <h3 className="calendar-ticket-title">Project</h3>
              </div>
              <div className="calendar-ticket-field calendar-ticket-field--timeline">
                <span className="calendar-ticket-eyebrow">Timeline</span>
                <p className="calendar-ticket-copy">8-12 weeks</p>
              </div>
              <div className="calendar-ticket-field calendar-ticket-field--services">
                <span className="calendar-ticket-eyebrow">Services</span>
                <p className="calendar-ticket-copy">
                  Branding,
                  <br />
                  Copy, Design,
                  <br />
                  Development
                </p>
              </div>
              <div className="calendar-ticket-field calendar-ticket-field--code">
                <div className="calendar-ticket-bars" role="img" aria-label="Reference DP02072025JS">
                  {BARS.map((width, index) => (
                    <span key={index} style={{ width }} />
                  ))}
                </div>
                <div className="calendar-ticket-serial">
                  <span>0</span>
                  <span>DP02072025JS</span>
                  <span>2</span>
                </div>
              </div>
            </div>
          </article>
        </div>

        <div className="calendar-ticket-layer calendar-ticket-layer--front">
          <article className="calendar-ticket calendar-ticket--front" aria-label="IEEE Sahrdaya season ticket">
            <div className="calendar-ticket-main">
              <div>
                <span className="font-pixel calendar-ticket-micro">Next season / {year}</span>
                <span className="font-pixel calendar-ticket-branch">Student branch</span>
              </div>
            </div>
            <div className="calendar-ticket-wordmark" aria-hidden="true">
              IEEE SAHRDAYA
            </div>
            <img
              src="/infinia-lettering.svg"
              alt=""
              aria-hidden="true"
              className="calendar-ticket-infinia"
            />
            <span className="calendar-ticket-perforation" aria-hidden="true" />
            <span className="calendar-ticket-notch calendar-ticket-notch--front-top" aria-hidden="true" />
            <span className="calendar-ticket-notch calendar-ticket-notch--front-bottom" aria-hidden="true" />
            <div className="calendar-ticket-stub calendar-ticket-stub--front">
              <div className="calendar-ticket-stub-top font-pixel">
                <span>Next</span>
                <span>{year}</span>
              </div>
              <div className="calendar-ticket-date">
                <strong className="font-pixel">TBA</strong>
                <p>date not announced yet</p>
              </div>
              <div>
                <hr className="calendar-ticket-rule" />
                <div className="calendar-ticket-bars" role="img" aria-label="Reference SB / 2026 / TBA">
                  {BARS.map((width, index) => (
                    <span key={index} style={{ width }} />
                  ))}
                </div>
                <div className="calendar-ticket-serial font-pixel">
                  <span>0</span>
                  <span>SB26TBA</span>
                  <span>2</span>
                </div>
              </div>
            </div>
          </article>
        </div>
      </div>

    </div>
  );
}
