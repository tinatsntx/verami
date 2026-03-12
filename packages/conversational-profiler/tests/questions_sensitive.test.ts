import { SENSITIVE_STEALTH } from '../src/questions_sensitive';

describe('SENSITIVE_STEALTH', () => {
  it('should be an array of sensitive stealth questions', () => {
    expect(Array.isArray(SENSITIVE_STEALTH)).toBe(true);
    expect(SENSITIVE_STEALTH.length).toBeGreaterThan(0);
  });

  describe('first_meet_logistics', () => {
    const question = SENSITIVE_STEALTH.find(q => q.id === 'first_meet_logistics');

    it('should exist', () => {
      expect(question).toBeDefined();
    });

    it('should trigger when date_style confidence is low', () => {
      expect(question?.when({ date_style: { confidence: 0.5, value: 'lowkey' } })).toBe(true);
    });

    it('should trigger when date_style is undefined', () => {
      expect(question?.when({})).toBe(true);
    });

    it('should not trigger when date_style confidence is high', () => {
      expect(question?.when({ date_style: { confidence: 0.7, value: 'lowkey' } })).toBe(false);
    });

    it('should have correct options', () => {
      expect(question?.options).toHaveLength(3);
      expect(question?.options[0].id).toBe('walk_coffee');
      expect(question?.options[1].id).toBe('activity');
      expect(question?.options[2].id).toBe('dinner');
    });
  });

  describe('weekend_tempo', () => {
    const question = SENSITIVE_STEALTH.find(q => q.id === 'weekend_tempo');

    it('should exist', () => {
      expect(question).toBeDefined();
    });

    it('should trigger when tempo confidence is low', () => {
      expect(question?.when({ tempo: { confidence: 0.5, value: 'active' } })).toBe(true);
    });

    it('should trigger when tempo is undefined', () => {
      expect(question?.when({})).toBe(true);
    });

    it('should not trigger when tempo confidence is high', () => {
      expect(question?.when({ tempo: { confidence: 0.7, value: 'active' } })).toBe(false);
    });

    it('should have correct options', () => {
      expect(question?.options).toHaveLength(3);
      expect(question?.options[0].id).toBe('outdoors');
      expect(question?.options[1].id).toBe('friends');
      expect(question?.options[2].id).toBe('home');
    });
  });
});
