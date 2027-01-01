import { Form } from "react-router";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { istInput } from "@/lib/festival";

export function FestivalSetup({
  revision,
  busy,
  start,
  deadline,
}: {
  revision: number;
  busy: boolean;
  start: string | null;
  deadline: string | null;
}) {
  return (
    <Form method="post" className="grid gap-3 mt-3">
      <input type="hidden" name="revision" value={revision} />
      <input type="hidden" name="intent" value="setup" />
      <p>
        First setup only. Use confirmed times in IST. Creates six simultaneous
        three-hour workshops with 50 seats each. No existing session will be
        replaced.
      </p>
      <label>
        Registration opens (IST)
        <Input
          type="datetime-local"
          name="start"
          defaultValue={istInput(start) || "2027-01-01T18:00"}
          required
        />
      </label>
      <label>
        Registration closes (IST)
        <Input
          type="datetime-local"
          name="deadline"
          defaultValue={istInput(deadline)}
          required
        />
      </label>
      <label>
        Event starts · 16 January (IST)
        <Input
          type="datetime-local"
          name="eventStart"
          min="2027-01-16T00:00"
          max="2027-01-16T23:59"
          required
        />
      </label>
      <label>
        Event ends · 17 January (IST)
        <Input
          type="datetime-local"
          name="eventEnd"
          min="2027-01-17T00:00"
          max="2027-01-17T23:59"
          required
        />
      </label>
      <label>
        Workshop start · 17 January (IST)
        <Input type="time" name="workshopStart" required />
      </label>
      <label>
        Six workshops in track order (JSON)
        <Textarea
          name="workshops"
          rows={9}
          maxLength={20000}
          required
          placeholder={
            '[{"title":"…","instructor":"…","prerequisites":"…","venue":""}, …]'
          }
        />
      </label>
      <label>
        <input required type="checkbox" name="confirmed" value="yes" /> I’ve
        reviewed all six tracks, eligibility, terms, dates, and the ₹1,600
        standard / ₹1,200 IEEE pricing.
      </label>
      <Button disabled={busy}>Approve setup · keep sales off</Button>
    </Form>
  );
}
