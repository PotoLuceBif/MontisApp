import { describe, expect, it } from 'vitest';
import { ageImage, empriseTuile, lireWebcam, titreCourt, tuilesWebcams, webcamsAutour, zoomTuiles } from '../src/webcams-calcul.js';

const WINDY = {
  title: 'Chamonix-Mont-Blanc › Nord-ouest: Place Balmat',
  webcamId: 1793906507,
  status: 'active',
  lastUpdatedOn: '2026-12-04T17:01:33.000Z',
  clusterSize: 3,
  images: {
    current: { thumbnail: 'https://imgproxy.windy.com/_/thumbnail/x.jpg', preview: 'https://imgproxy.windy.com/_/preview/x.jpg' },
    daylight: { preview: 'https://imgproxy.windy.com/_/preview/jour.jpg' },
  },
  location: { city: 'Chamonix-Mont-Blanc', country: 'France', latitude: 45.92273, longitude: 6.8703 },
  player: { day: 'https://webcams.windy.com/webcams/public/embed/player/1793906507/day' },
  urls: { detail: 'https://windy.com/webcams/1793906507' },
};

describe('Webcams', () => {
  it('lit une webcam de Windy', () => {
    const w = lireWebcam(WINDY);
    expect(w).toMatchObject({ id: '1793906507', lat: 45.92273, lng: 6.8703, ville: 'Chamonix-Mont-Blanc', n: 3, active: true });
    expect(w.apercu).toContain('preview');
    expect(w.lecteur).toContain('/day');
    expect(lireWebcam({ ...WINDY, location: {} })).toBeNull();
    expect(lireWebcam({ ...WINDY, clusterSize: undefined }).n).toBe(1);
  });

  it('raccourcit le titre sans la ville', () => {
    expect(titreCourt(lireWebcam(WINDY))).toBe('Nord-ouest: Place Balmat');
    expect(titreCourt({ titre: 'Chamonix-Mont-Blanc: Place Balmat', ville: 'Chamonix-Mont-Blanc' })).toBe('Place Balmat');
    expect(titreCourt({ titre: 'Aiguille du Midi', ville: 'Chamonix' })).toBe('Aiguille du Midi');
  });

  it('date l’image sans jamais la présenter comme actuelle si elle est vieille', () => {
    const maintenant = Date.parse('2026-12-04T18:00:00Z');
    expect(ageImage('2026-12-04T17:52:00Z', maintenant)).toEqual({ minutes: 8, etat: 'direct' });
    expect(ageImage('2026-12-04T14:00:00Z', maintenant).etat).toBe('ancienne');
    expect(ageImage('2026-12-01T14:00:00Z', maintenant).etat).toBe('perimee');
    expect(ageImage(null, maintenant).etat).toBe('perimee');
  });

  it('emprise d’une tuile, dans la limite de Windy (360 / 2^z en hauteur)', () => {
    const e = empriseTuile(8, 132, 90);
    expect(e.ouest).toBeCloseTo(5.625, 3);
    expect(e.est).toBeCloseTo(7.03125, 3);
    expect(e.nord).toBeGreaterThan(e.sud);
    for (const [z, x, y] of [[4, 8, 5], [10, 531, 363], [18, 135000, 93000]]) {
      const b = empriseTuile(z, x, y);
      expect(b.nord - b.sud).toBeLessThanOrEqual(360 / 2 ** z);
    }
  });

  it('tuiles de la vue, au palier de zoom de la carte, bornées', () => {
    expect(zoomTuiles(2.5)).toBe(4);
    expect(zoomTuiles(11.7)).toBe(11);
    expect(zoomTuiles(21)).toBe(18);
    const tuiles = tuilesWebcams({ ouest: 6.6, sud: 45.8, est: 7.1, nord: 46.05 }, 10.3, { lng: 6.85, lat: 45.92 }, 4);
    expect(tuiles).toHaveLength(4);
    expect(tuiles.every((t) => t.z === 10)).toBe(true);
  });

  it('webcams autour d’un point : les plus proches d’abord, les périmées à la fin', () => {
    const maintenant = Date.parse('2026-12-04T18:00:00Z');
    const liste = [
      { id: 'loin', lat: 46.0, lng: 6.9, maj: '2026-12-04T17:50:00Z' },
      { id: 'vieille', lat: 45.921, lng: 6.871, maj: '2026-11-01T10:00:00Z' },
      { id: 'pres', lat: 45.925, lng: 6.87, maj: '2026-12-04T17:30:00Z' },
    ];
    const r = webcamsAutour(liste, { lng: 6.87, lat: 45.92 }, maintenant);
    expect(r.map((w) => w.id)).toEqual(['pres', 'loin', 'vieille']);
    expect(r[0].distance).toBeCloseTo(0.556, 2);
  });
});
