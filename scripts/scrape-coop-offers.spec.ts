import { describe, expect, it } from 'vitest';
import { parseFlyerValidityPeriod, verifyOfferCoverage } from './scrape-coop-offers.mjs';

describe('Coop offer coverage', () => {
  const first = { productName: 'Kaffe', text: 'Kaffe\n20 kronor' };
  const second = { productName: 'Mjölk', text: 'Mjölk\n15 kronor' };
  const other = { productName: 'Smör', text: 'Smör\n15 kronor' };

  it('accepts overlapping departments when their union matches the full list', () => {
    expect(() => verifyOfferCoverage([first, second], [first, second, first], 2)).not.toThrow();
  });

  it('rejects duplicate or missing full-list cards and a different department union', () => {
    expect(() => verifyOfferCoverage([first, first], [first, second], 2)).toThrow('fullständiga');
    expect(() => verifyOfferCoverage([first], [first], 2)).toThrow('fullständiga');
    expect(() => verifyOfferCoverage([first, second], [first, other], 2)).toThrow('Avdelningarnas');
  });
});

describe('Coop flyer PDF validation', () => {
  it('uses the printed flyer validity dates rather than inferring the full ISO week', () => {
    expect(parseFlyerValidityPeriod('PRISER 16/11–22/11', '2026-47')).toEqual({
      startDate: '2026-11-16',
      endDate: '2026-11-22',
    });
  });

  it('handles a printed period spanning the end of the calendar year', () => {
    expect(parseFlyerValidityPeriod('PRISER 28/12–3/1', '2026-53')).toEqual({
      startDate: '2026-12-28',
      endDate: '2027-01-03',
    });
  });

  it('rejects missing, ambiguous, or week-mismatched dates', () => {
    expect(() => parseFlyerValidityPeriod('Ingen datum', '2026-47')).toThrow(
      'kunde inte identifieras entydigt',
    );
    expect(() =>
      parseFlyerValidityPeriod('PRISER 16/11–22/11 PRISER 16/11–22/11', '2026-47'),
    ).toThrow('kunde inte identifieras entydigt');
    expect(() => parseFlyerValidityPeriod('PRISER 9/11–15/11', '2026-47')).toThrow('stämmer inte');
  });
});
