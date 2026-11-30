// One-line hint shown under document upload controls.
export const UPLOAD_FORMAT_TEXT = 'PDF or image files open in the app. Word documents will download instead, so please upload PDFs when you can.'

export default function UploadFormatNote({ style }) {
  return (
    <div style={{ fontSize:'11px', color:'var(--text-muted)', lineHeight:1.5, marginTop:'6px', ...style }}>
      {UPLOAD_FORMAT_TEXT}
    </div>
  )
}
