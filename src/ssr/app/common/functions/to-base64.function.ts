/** For what can only take text */
export const toBase64 = (bytes: ArrayBuffer) =>
    btoa(new Uint8Array(bytes).reduce((text, byte) => text + String.fromCharCode(byte), ''));
