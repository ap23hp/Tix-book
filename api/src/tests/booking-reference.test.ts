import { describe, it, expect } from "@jest/globals";
import { newReference, REFERENCE_ALPHABET } from "../lib/bookings.js";

// Booking references (CodeQL alert #8). No database.
describe("newReference", () => {
  it("is TIX- and 8 characters from the alphabet", () => {
    for (let i = 0; i < 1000; i++) {
      expect(newReference()).toMatch(/^TIX-[A-HJKMNP-Z2-9]{8}$/);
    }
    expect(REFERENCE_ALPHABET).toHaveLength(31);
  });

  // The old code took a random byte % 31: the first 8 characters came up
  // 9 times in 256 and the other 23 only 8, so the first 8 were 12.5% more
  // likely. 20,000 references give 160,000 characters (about 5,200 each),
  // so the two groups' averages land within about 1% of each other when
  // every character is equally likely; 5% leaves room for chance.
  it("picks every character with the same chance", () => {
    const counts = new Map<string, number>();
    for (let i = 0; i < 20_000; i++) {
      for (const ch of newReference().slice(4)) {
        counts.set(ch, (counts.get(ch) ?? 0) + 1);
      }
    }
    const average = (chars: string) =>
      [...chars].reduce((sum, ch) => sum + (counts.get(ch) ?? 0), 0) /
      chars.length;
    const first8 = average(REFERENCE_ALPHABET.slice(0, 8));
    const rest = average(REFERENCE_ALPHABET.slice(8));
    expect(first8 / rest).toBeGreaterThan(0.95);
    expect(first8 / rest).toBeLessThan(1.05);
  });
});
