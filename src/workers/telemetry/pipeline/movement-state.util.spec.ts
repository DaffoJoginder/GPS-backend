import { describe, expect, it } from 'vitest';
import { classifyMovementState } from './movement-state.util.js';

describe('classifyMovementState', () => {
  it('is OFFLINE past 5 minutes of silence, regardless of last known state', () => {
    expect(classifyMovementState({ ignition: true, speedKmph: 40, secondsSinceLastPacket: 301 })).toBe('OFFLINE');
  });

  it('is STOPPED when ignition is off', () => {
    expect(classifyMovementState({ ignition: false, speedKmph: 0, secondsSinceLastPacket: 10 })).toBe('STOPPED');
  });

  it('is IDLE when ignition is on but speed is under the threshold', () => {
    expect(classifyMovementState({ ignition: true, speedKmph: 2, secondsSinceLastPacket: 10 })).toBe('IDLE');
  });

  it('is MOVING when ignition is on and speed is at/above the threshold', () => {
    expect(classifyMovementState({ ignition: true, speedKmph: 5, secondsSinceLastPacket: 10 })).toBe('MOVING');
    expect(classifyMovementState({ ignition: true, speedKmph: 40, secondsSinceLastPacket: 10 })).toBe('MOVING');
  });

  it('uses speed alone when ignition is unknown (null)', () => {
    expect(classifyMovementState({ ignition: null, speedKmph: 30, secondsSinceLastPacket: 10 })).toBe('MOVING');
    expect(classifyMovementState({ ignition: null, speedKmph: 2, secondsSinceLastPacket: 10 })).toBe('STOPPED');
    expect(classifyMovementState({ ignition: null, speedKmph: 30, secondsSinceLastPacket: 301 })).toBe('OFFLINE');
  });
});
