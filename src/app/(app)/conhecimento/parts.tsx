'use client';

import { useState } from 'react';

import { Sheet } from '@/components/sheet';
import { Button, Field, Select } from '@/components/ui';
import { isClientPage, subtreeIds, type Area, type KnowledgeRow } from '@/lib/knowledge';

/** As áreas como opções de um select: as da empresa primeiro, o Pessoal por último. */
export function AreaOptions({ areas }: { areas: Area[] }) {
  return (
    <>
      {[...areas.filter((a) => a.kind !== 'pessoal'), ...areas.filter((a) => a.kind === 'pessoal')].map((a) => (
        <option key={a.id} value={a.id}>
          {a.kind === 'pessoal' ? 'Pessoal (só você vê)' : a.name}
        </option>
      ))}
    </>
  );
}

/** Confirmação de apagar de vez, a mesma na lista e dentro da página. */
export function DeletePageSheet({ open, title, onClose, onConfirm }: { open: boolean; title: string; onClose: () => void; onConfirm: () => void }) {
  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Apagar esta página de vez?"
      description={`"${title}" some para todo mundo e não dá para desfazer. Se for só para tirar da frente, arquive.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button variant="danger" data-autofocus onClick={onConfirm}>
            Apagar de vez
          </Button>
        </>
      }
    >
      {null}
    </Sheet>
  );
}

/** Mover: escolhe a área e, se quiser, a página dentro da qual ela fica. As subpáginas vão junto. */
export function MoveSheet({
  page,
  areas,
  rows,
  onClose,
  onMove,
}: {
  page: { id: number; title: string; areaId: number | null; parentId: number | null };
  areas: Area[];
  rows: KnowledgeRow[];
  onClose: () => void;
  onMove: (to: { areaId: number; parentId: number | null }) => void;
}) {
  const [areaId, setAreaId] = useState(String(page.areaId ?? areas.find((a) => a.kind !== 'pessoal')?.id ?? areas[0]?.id ?? ''));
  const [parentId, setParentId] = useState(String(page.parentId ?? ''));
  const inside = subtreeIds(rows, page.id);
  const parents = rows.filter((r) => !r.archived && !isClientPage(r) && r.areaId === Number(areaId) && !inside.has(r.id)).sort((a, b) => a.title.localeCompare(b.title, 'pt-BR'));
  const same = Number(areaId) === page.areaId && (parentId ? Number(parentId) : null) === page.parentId;
  return (
    <Sheet
      open
      onClose={onClose}
      title="Mover página"
      description={`"${page.title}" e as subpáginas dela vão juntas.`}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            Cancelar
          </Button>
          <Button onClick={() => onMove({ areaId: Number(areaId), parentId: parentId ? Number(parentId) : null })} disabled={!areaId || same}>
            Mover
          </Button>
        </>
      }
    >
      <div className="grid gap-4">
        <Field label="Área" htmlFor="mv-area" hint="Pessoal só você vê.">
          <Select
            id="mv-area"
            data-autofocus
            value={areaId}
            onChange={(e) => {
              setAreaId(e.target.value);
              setParentId('');
            }}
          >
            <AreaOptions areas={areas} />
          </Select>
        </Field>
        <Field label="Dentro de" htmlFor="mv-parent">
          <Select id="mv-parent" value={parentId} onChange={(e) => setParentId(e.target.value)}>
            <option value="">Nenhuma página (fica no topo da área)</option>
            {parents.map((r) => (
              <option key={r.id} value={r.id}>
                {r.title}
              </option>
            ))}
          </Select>
        </Field>
      </div>
    </Sheet>
  );
}
