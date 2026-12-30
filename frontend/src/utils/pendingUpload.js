// Hands a file chosen in one place (e.g. the home page Quick Scan) to the
// detection page, which then starts the analysis straight away.
let pending = null;
let pendingSource = null; // e.g. the original video a voice track was taken from

export function setPendingUpload(file, sourceFile = null) {
  pending = file || null;
  pendingSource = sourceFile || null;
}

export function takePendingUpload() {
  const f = pending;
  pending = null;
  return f;
}

// call right after takePendingUpload(): the file it came from (or null)
export function takePendingSource() {
  const s = pendingSource;
  pendingSource = null;
  return s;
}

// Same idea for text (e.g. an email converted by the File Converter -> phishing scanner).
let pendingText = null;

export function setPendingText(text) {
  pendingText = text || null;
}

export function takePendingText() {
  const t = pendingText;
  pendingText = null;
  return t;
}
