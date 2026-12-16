import {
  Download,
  Eye,
  FileArchive,
  FileImage,
  FileSpreadsheet,
  FileText,
  FileType2,
  Pencil,
  RefreshCw,
  Trash2,
} from "lucide-react";

import type { EmployeeDocument } from "../types/employee-document.types";
import type { MouseEvent } from "react";

interface EmployeeDocumentTableProps {
  documents: EmployeeDocument[];
  canManage: boolean;
  onPreview: (document: EmployeeDocument) => void;
  onDownload: (document: EmployeeDocument) => void;
  // edited by wali: Pass action clicks upward so forms can animate from the trigger.
  onEdit: (document: EmployeeDocument, event: MouseEvent<HTMLButtonElement>) => void;
  onReplace: (document: EmployeeDocument, event: MouseEvent<HTMLButtonElement>) => void;
  onDelete: (document: EmployeeDocument, event: MouseEvent<HTMLButtonElement>) => void;
}

function formatCategory(value: string): string {
  return value
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/* Kept for reference in case the size display is needed again.
function formatBytes(value: string | null): string {
  if (!value) return "—";
  const bytes = Number(value);
  if (!Number.isFinite(bytes)) return value;
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 ** 2) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 ** 2).toFixed(1)} MB`;
}
*/

function hasExpired(expiryDate: string | null): boolean {
  if (!expiryDate) return false;
  const today = new Date();
  const todayDate = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  return expiryDate.slice(0, 10) < todayDate;
}

function formatExpiryDate(expiryDate: string): string {
  const [year, month, day] = expiryDate.slice(0, 10).split("-");
  return `${day}/${month}/${year}`;
}

function DocumentIcon({ mimeType }: { mimeType: string | null }) {
  if (mimeType?.startsWith("image/")) return <FileImage size={18} />;
  if (mimeType?.includes("spreadsheet")) return <FileSpreadsheet size={18} />;
  if (mimeType?.includes("presentation")) return <FileType2 size={18} />;
  if (mimeType?.includes("wordprocessing")) return <FileText size={18} />;
  if (mimeType === "application/pdf") return <FileArchive size={18} />;
  return <FileText size={18} />;
}

export function EmployeeDocumentTable({
  documents,
  canManage,
  onPreview,
  onDownload,
  onEdit,
  onReplace,
  onDelete,
}: EmployeeDocumentTableProps) {
  return (
    <div className="doc-table-wrap">
      <table className="doc-table">
        <thead>
          <tr>
            <th>Document</th>
            <th>Category</th>
            <th>Uploaded by</th>
            <th aria-label="Actions" />
          </tr>
        </thead>
        <tbody>
          {documents.map((document) => (
            <tr key={document.documentId}>
              <td>
                <div className="doc-file-cell">
                  <span className="doc-file-icon">
                    <DocumentIcon mimeType={document.mimeType} />
                  </span>
                  <div>
                    <div className="doc-title-line">
                      <strong>{document.documentTitle ?? document.originalFilename}</strong>
                      {document.expiryDate ? <span className="doc-expiry-label">Expiry: {formatExpiryDate(document.expiryDate)}</span> : null}
                    </div>
                    <small>{document.originalFilename}</small>
                    {hasExpired(document.expiryDate) ? <small className="doc-expired-label">Expired</small> : null}
                  </div>
                </div>
              </td>
              <td>
                <span className="doc-category-badge">
                  {formatCategory(document.documentCategory)}
                </span>
              </td>
              <td>
                <div className="doc-uploader-cell">
                  <strong>{document.uploaderFullName ?? document.uploaderUsername ?? "System"}</strong>
                  <small>{new Date(document.createdAt).toLocaleDateString("en-GB")}</small>
                </div>
              </td>
              <td>
                <div className="doc-row-actions">
                  <button type="button" title="Preview" onClick={() => onPreview(document)}>
                    <Eye size={15} />
                  </button>
                  <button type="button" title="Download" onClick={() => onDownload(document)}>
                    <Download size={15} />
                  </button>
                  {canManage ? (
                    <>
                      <button type="button" title="Edit details" onClick={(event) => onEdit(document, event)}>
                        <Pencil size={15} />
                      </button>
                      <button type="button" title="Replace file" onClick={(event) => onReplace(document, event)}>
                        <RefreshCw size={15} />
                      </button>
                      <button type="button" className="is-danger" title="Delete" onClick={(event) => onDelete(document, event)}>
                        <Trash2 size={15} />
                      </button>
                    </>
                  ) : null}
                </div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
