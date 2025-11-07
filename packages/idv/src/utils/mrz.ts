const MRZ_WEIGHTS = [7, 3, 1];
const MRZ_CHARS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ<";

function charValue(char: string): number {
  const idx = MRZ_CHARS.indexOf(char);
  return idx >= 0 ? idx : 0;
}

export function computeMrzChecksum(value: string): number {
  const cleaned = value.replace(/[^0-9A-Z<]/gi, "").toUpperCase();
  let sum = 0;
  for (let i = 0; i < cleaned.length; i += 1) {
    const val = charValue(cleaned[i]);
    sum += val * MRZ_WEIGHTS[i % MRZ_WEIGHTS.length];
  }
  return sum % 10;
}

export function verifyMrzLine(line: string, checksumDigit: string): boolean {
  return computeMrzChecksum(line) === Number(checksumDigit);
}

export function parseMrz(mrz: string) {
  const lines = mrz
    .trim()
    .split(/\r?\n/)
    .map((line) => line.trim());
  if (lines.length < 2) {
    throw new Error("MRZ must include at least two lines");
  }

  const lineTwo = lines[1].replace(/\s+/g, "");

  const documentNumber = lineTwo.slice(0, 9);
  const documentChecksum = lineTwo[9];
  const birthDate = lineTwo.slice(13, 19);
  const birthChecksum = lineTwo[19];
  const expiryDate = lineTwo.slice(21, 27);
  const expiryChecksum = lineTwo[27];

  const documentValid = documentNumber.length >= 1 && verifyMrzLine(documentNumber, documentChecksum);
  const birthValid = birthDate.length === 6 && verifyMrzLine(birthDate, birthChecksum);
  const expiryValid = expiryDate.length === 6 && verifyMrzLine(expiryDate, expiryChecksum);

  return {
    documentNumber,
    birthDate,
    expiryDate,
    checksum: documentValid && birthValid && expiryValid
  };
}
