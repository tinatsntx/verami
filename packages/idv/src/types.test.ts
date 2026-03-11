import { describe, it, expect } from 'vitest';
import type {
  DocumentCapture,
  SelfieCapture,
  CaptureBundle,
  IdvScores,
  IdvResult,
  IdvProvider
} from './types';

describe('IDV Types', () => {
  it('should allow valid DocumentCapture objects', () => {
    const docCapture: DocumentCapture = {
      mrz: 'P<USASAMPLE<<JOHN<<<<<<<<<<<<<<<<<<<<<<<<<<',
      frontQuality: 0.95,
      backQuality: 0.92,
      screenshotConfidence: 0.01,
      printScanConfidence: 0.02,
      docEmbedding: [0.1, 0.2, 0.3],
      nfcVerified: true
    };

    expect(docCapture).toBeDefined();
    expect(docCapture.mrz).toBeTypeOf('string');
    expect(docCapture.nfcVerified).toBe(true);
  });

  it('should allow valid DocumentCapture without optional fields', () => {
    const docCapture: DocumentCapture = {
      mrz: 'P<USASAMPLE<<JOHN<<<<<<<<<<<<<<<<<<<<<<<<<<',
      frontQuality: 0.95,
      backQuality: 0.92,
      screenshotConfidence: 0.01,
      printScanConfidence: 0.02,
      docEmbedding: [0.1, 0.2, 0.3]
    };

    expect(docCapture).toBeDefined();
    expect(docCapture.nfcVerified).toBeUndefined();
  });

  it('should allow valid SelfieCapture objects', () => {
    const selfie: SelfieCapture = {
      embedding: [0.4, 0.5, 0.6],
      passiveLiveness: 0.98,
      activeLiveness: 0.99
    };

    expect(selfie).toBeDefined();
    expect(selfie.embedding.length).toBeGreaterThan(0);
  });

  it('should allow valid CaptureBundle objects', () => {
    const bundle: CaptureBundle = {
      document: {
        mrz: 'ABC123456',
        frontQuality: 0.9,
        backQuality: 0.85,
        screenshotConfidence: 0.1,
        printScanConfidence: 0.1,
        docEmbedding: [0.1]
      },
      selfie: {
        embedding: [0.2],
        passiveLiveness: 0.9,
        activeLiveness: 0.95
      },
      challengeResponses: ['challenge_1_completed', 'challenge_2_completed']
    };

    expect(bundle).toBeDefined();
    expect(bundle.challengeResponses).toHaveLength(2);
  });

  it('should allow valid IdvScores objects', () => {
    const scores: IdvScores = {
      document: 98,
      face: 95,
      liveness: 99,
      mrzChecksumValid: true,
      tamperScore: 2,
      screenshotScore: 1
    };

    expect(scores).toBeDefined();
    expect(scores.mrzChecksumValid).toBe(true);
  });

  it('should allow valid IdvResult objects', () => {
    const result: IdvResult = {
      scores: {
        document: 98,
        face: 95,
        liveness: 99,
        mrzChecksumValid: true,
        tamperScore: 2,
        screenshotScore: 1
      },
      reasons: ['Liveness verification passed', 'Document appears genuine'],
      suspect: false
    };

    expect(result).toBeDefined();
    expect(result.suspect).toBe(false);
    expect(result.reasons.length).toBeGreaterThan(0);
  });

  it('should allow implementing IdvProvider interface', async () => {
    const mockProvider: IdvProvider = {
      analyze: async (_captures: CaptureBundle): Promise<IdvResult> => {
        return {
          scores: {
            document: 90,
            face: 90,
            liveness: 90,
            mrzChecksumValid: true,
            tamperScore: 0,
            screenshotScore: 0
          },
          reasons: [],
          suspect: false
        };
      }
    };

    const dummyBundle: CaptureBundle = {
      document: {
        mrz: 'MOCK',
        frontQuality: 1,
        backQuality: 1,
        screenshotConfidence: 0,
        printScanConfidence: 0,
        docEmbedding: []
      },
      selfie: {
        embedding: [],
        passiveLiveness: 1,
        activeLiveness: 1
      },
      challengeResponses: []
    };

    const result = await mockProvider.analyze(dummyBundle);
    expect(result).toBeDefined();
    expect(result.suspect).toBe(false);
  });
});
