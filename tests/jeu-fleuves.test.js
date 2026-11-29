import { describe, expect, it } from 'vitest';
import { plusProcheDuFleuve, seuilFleuve } from '../src/jeu-calcul.js';

// La Loire, simplifiée : Roanne → Orléans → Nantes
const loire = [[[4.07, 46.04], [3.1, 46.99], [1.9, 47.9], [0.69, 47.39], [-1.55, 47.21]]];

describe('fleuves', () => {
  it('donne zéro sur le fleuve, et la distance à côté', () => {
    expect(plusProcheDuFleuve([1.9, 47.9], loire).distance).toBeLessThan(0.1);
    // Paris est à une centaine de km de la Loire à Orléans
    const paris = plusProcheDuFleuve([2.35, 48.86], loire);
    expect(paris.distance).toBeGreaterThan(90);
    expect(paris.distance).toBeLessThan(120);
    expect(paris.position[0]).toBeGreaterThan(1.8);
    expect(paris.position[0]).toBeLessThan(2.8);
  });

  it('trouve le plus proche sur un segment, pas seulement aux sommets', () => {
    // Entre Orléans et Tours, juste au-dessus du tracé
    const ici = plusProcheDuFleuve([1.3, 47.75], loire);
    expect(ici.distance).toBeLessThan(15);
  });

  it('passe l’antiméridien', () => {
    const fleuve = [[[179.5, 65], [-179.5, 65]]];
    expect(plusProcheDuFleuve([-179.9, 65], fleuve).distance).toBeLessThan(1);
    expect(plusProcheDuFleuve([179.9, 65.2], fleuve).distance).toBeLessThan(25);
  });

  it('accepte un écart selon la taille du pays', () => {
    expect(seuilFleuve()).toBe(100);
    expect(seuilFleuve([-4.76, 42.34, 8.14, 51.1])).toBeGreaterThan(30); // France
    expect(seuilFleuve([5.9, 45.8, 10.5, 47.8])).toBeLessThanOrEqual(15); // Suisse
  });
});
