import { useState } from 'react';
import { Download, FileSpreadsheet } from 'lucide-react';
import { Button, useToast } from '../ui/index.js';
import { apiDownload } from '../../lib/api.js';

/**
 * "CSV" and "Excel" downloads of an admin list, with its current filters and every page.
 * `path` is the export endpoint; `filters` holds the list's filter values (blanks dropped).
 */
export default function ExportButtons({ path, filters = {}, name, className }) {
  const toast = useToast();
  const [busy, setBusy] = useState(null);
  const download = async (format) => {
    setBusy(format);
    try {
      const qs = new URLSearchParams(
        Object.entries({ ...filters, format }).filter(([, v]) => v !== '' && v != null),
      ).toString();
      await apiDownload(`${path}?${qs}`, `${name}.${format}`);
      toast.success('Download ready.');
    } catch (e) {
      toast.error(e.message);
    } finally {
      setBusy(null);
    }
  };
  return (
    <div className={className ?? 'flex flex-wrap justify-end gap-2'}>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => download('csv')}
        loading={busy === 'csv'}
        aria-label={`Download ${name} as CSV`}
      >
        <Download className="h-4 w-4" aria-hidden /> CSV
      </Button>
      <Button
        variant="secondary"
        size="sm"
        onClick={() => download('xlsx')}
        loading={busy === 'xlsx'}
        aria-label={`Download ${name} as Excel`}
      >
        <FileSpreadsheet className="h-4 w-4" aria-hidden /> Excel
      </Button>
    </div>
  );
}
