import React, { useMemo, useState } from 'react';
import {
  Tag,
  Plus,
  Pencil,
  Check,
  X,
  Archive,
  RotateCcw,
  Trash2,
  Lock,
} from 'lucide-react';
import {
  CategoryDefinition,
  ChurchConfig,
  ExpenseCategoryGroup,
  LedgerCategoryType,
  Transaction,
} from '../types/treasury';
import {
  createCategorySlug,
  resolveCategoriesCatalog,
} from '../utils/categoriesCatalog';
import { ToastVariant } from './FeedbackUI';

interface CategoriesManagerSectionProps {
  config: ChurchConfig;
  transactions: Transaction[];
  isAdmin: boolean;
  onSaveConfig: (config: ChurchConfig) => Promise<void>;
  onNotify: (message: string, variant?: ToastVariant) => void;
}

export const CategoriesManagerSection: React.FC<CategoriesManagerSectionProps> = ({
  config,
  transactions,
  isAdmin,
  onSaveConfig,
  onNotify,
}) => {
  const [activeType, setActiveType] = useState<LedgerCategoryType>('income');
  const [newLabel, setNewLabel] = useState('');
  const [newGroup, setNewGroup] = useState<ExpenseCategoryGroup>('general');
  const [newDescription, setNewDescription] = useState('');
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editLabel, setEditLabel] = useState('');
  const [editGroup, setEditGroup] = useState<ExpenseCategoryGroup>('general');
  const [isSaving, setIsSaving] = useState(false);

  const catalog = useMemo(() => resolveCategoriesCatalog(config), [config]);

  const txCountByKey = useMemo(() => {
    const map = new Map<string, number>();
    for (const tx of transactions) {
      const key = `${tx.type}::${tx.category}`;
      map.set(key, (map.get(key) || 0) + 1);
    }
    return map;
  }, [transactions]);

  const visibleList = useMemo(
    () => catalog.filter((c) => c.type === activeType),
    [catalog, activeType]
  );

  const persistCatalog = async (nextCatalog: CategoryDefinition[], successMessage: string) => {
    if (!isAdmin) return;
    setIsSaving(true);
    try {
      await onSaveConfig({
        ...config,
        customCategories: nextCatalog,
        updatedAt: new Date().toISOString(),
      });
      onNotify(successMessage, 'success');
    } finally {
      setIsSaving(false);
    }
  };

  const handleAddCategory = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isAdmin) return;
    const cleanLabel = newLabel.trim();
    if (!cleanLabel) return;

    const duplicate = catalog.find(
      (c) => c.type === activeType && c.label.trim().toLowerCase() === cleanLabel.toLowerCase()
    );
    if (duplicate) {
      onNotify(`Ya existe una categoría llamada "${duplicate.label}".`, 'warning');
      return;
    }

    const existingIds = new Set(catalog.map((c) => c.id));
    const id = createCategorySlug(cleanLabel, existingIds);

    const created: CategoryDefinition = {
      id,
      label: cleanLabel.slice(0, 80),
      type: activeType,
      ...(activeType === 'expense' ? { group: newGroup } : {}),
      ...(newDescription.trim() ? { description: newDescription.trim().slice(0, 140) } : {}),
      active: true,
      protected: false,
    };

    await persistCatalog(
      [...catalog, created],
      `Categoría "${created.label}" añadida a ${activeType === 'income' ? 'Ingresos' : 'Egresos'}.`
    );
    setNewLabel('');
    setNewDescription('');
  };

  const startEdit = (cat: CategoryDefinition) => {
    setEditingId(cat.id);
    setEditLabel(cat.label);
    setEditGroup(cat.group || 'general');
  };

  const handleSaveEdit = async (cat: CategoryDefinition) => {
    const cleanLabel = editLabel.trim();
    if (!cleanLabel) return;

    const nextCatalog = catalog.map((item) => {
      if (item.id !== cat.id || item.type !== cat.type) return item;
      return {
        ...item,
        label: cleanLabel.slice(0, 80),
        ...(item.type === 'expense' ? { group: editGroup } : {}),
      };
    });

    setEditingId(null);
    await persistCatalog(nextCatalog, `Categoría actualizada a "${cleanLabel}".`);
  };

  const handleToggleArchive = async (cat: CategoryDefinition) => {
    if (cat.protected) return;
    const nextActive = !cat.active;
    const nextCatalog = catalog.map((item) =>
      item.id === cat.id && item.type === cat.type ? { ...item, active: nextActive } : item
    );
    await persistCatalog(
      nextCatalog,
      nextActive
        ? `"${cat.label}" reactivada para nuevos registros.`
        : `"${cat.label}" archivada (los registros históricos conservan su nombre).`
    );
  };

  const handleDeleteUnused = async (cat: CategoryDefinition) => {
    if (cat.protected) return;
    const usedCount = txCountByKey.get(`${cat.type}::${cat.id}`) || 0;
    if (usedCount > 0) {
      await handleToggleArchive(cat);
      return;
    }
    const nextCatalog = catalog.filter(
      (item) => !(item.id === cat.id && item.type === cat.type)
    );
    await persistCatalog(nextCatalog, `Categoría "${cat.label}" eliminada del catálogo.`);
  };

  const incomeCount = catalog.filter((c) => c.type === 'income' && c.active).length;
  const expenseCount = catalog.filter((c) => c.type === 'expense' && c.active).length;

  return (
    <div className="bg-white rounded-xl border border-slate-200 overflow-hidden">
      <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Tag className="w-4 h-4 text-amber-600 shrink-0" />
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Catálogo de Categorías (Ingresos, Egresos y Presupuesto)
            </h2>
            <p className="text-xs text-slate-500">
              Crea, edita o archiva rubros cada año. Se sincronizan automáticamente en toda la aplicación.
            </p>
          </div>
        </div>

        <div className="inline-flex items-center p-1 bg-slate-100 rounded-lg text-xs self-start sm:self-auto shrink-0">
          <button
            type="button"
            onClick={() => {
              setActiveType('income');
              setEditingId(null);
            }}
            className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeType === 'income'
                ? 'bg-white text-emerald-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Ingresos ({incomeCount})
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveType('expense');
              setEditingId(null);
            }}
            className={`px-3 py-1.5 rounded-md font-semibold transition-colors whitespace-nowrap cursor-pointer ${
              activeType === 'expense'
                ? 'bg-white text-rose-700 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Egresos ({expenseCount})
          </button>
        </div>
      </div>

      {/* Add Category Inline Form */}
      <form
        onSubmit={handleAddCategory}
        className="px-6 py-4 bg-slate-50/70 border-b border-slate-200 grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
      >
        <div className={activeType === 'expense' ? 'md:col-span-4' : 'md:col-span-5'}>
          <label htmlFor="new-cat-label" className="block text-xs font-semibold text-slate-700 mb-1">
            Nombre de la nueva categoría *
          </label>
          <input
            id="new-cat-label"
            type="text"
            maxLength={80}
            value={newLabel}
            onChange={(e) => setNewLabel(e.target.value)}
            placeholder={
              activeType === 'income'
                ? 'Ej. Siembras, Ofrenda Especial...'
                : 'Ej. Santa Cena, Plan Celular Pastoral...'
            }
            disabled={!isAdmin || isSaving}
            className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        {activeType === 'expense' && (
          <div className="md:col-span-3">
            <label htmlFor="new-cat-group" className="block text-xs font-semibold text-slate-700 mb-1">
              Subgrupo en Presupuesto
            </label>
            <select
              id="new-cat-group"
              value={newGroup}
              onChange={(e) => setNewGroup(e.target.value as ExpenseCategoryGroup)}
              disabled={!isAdmin || isSaving}
              className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
            >
              <option value="general">Gastos Generales</option>
              <option value="personal">Gastos de Personal</option>
            </select>
          </div>
        )}

        <div className={activeType === 'expense' ? 'md:col-span-3' : 'md:col-span-5'}>
          <label htmlFor="new-cat-desc" className="block text-xs font-semibold text-slate-700 mb-1">
            Descripción corta (opcional)
          </label>
          <input
            id="new-cat-desc"
            type="text"
            maxLength={140}
            value={newDescription}
            onChange={(e) => setNewDescription(e.target.value)}
            placeholder="Nota breve para el equipo..."
            disabled={!isAdmin || isSaving}
            className="w-full px-3 py-2 text-xs sm:text-sm border border-slate-300 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
          />
        </div>

        <div className="md:col-span-2">
          <button
            type="submit"
            disabled={!isAdmin || isSaving || !newLabel.trim()}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg bg-slate-900 hover:bg-slate-800 disabled:opacity-50 text-white text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5 text-amber-400" />
            <span>Agregar</span>
          </button>
        </div>
      </form>

      {/* Categories Table */}
      <div className="divide-y divide-slate-100">
        {visibleList.map((cat) => {
          const usedCount = txCountByKey.get(`${cat.type}::${cat.id}`) || 0;
          const isEditing = editingId === cat.id;

          return (
            <div
              key={`${cat.type}-${cat.id}`}
              className={`px-6 py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs ${
                !cat.active ? 'bg-slate-50/70 opacity-75' : ''
              }`}
            >
              {isEditing ? (
                <div className="flex-1 flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    maxLength={80}
                    value={editLabel}
                    onChange={(e) => setEditLabel(e.target.value)}
                    aria-label="Editar nombre de categoría"
                    className="flex-1 min-w-[180px] px-2.5 py-1.5 text-xs sm:text-sm border border-amber-400 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-amber-500"
                  />
                  {cat.type === 'expense' && (
                    <select
                      value={editGroup}
                      onChange={(e) => setEditGroup(e.target.value as ExpenseCategoryGroup)}
                      aria-label="Editar subgrupo de gasto"
                      className="px-2.5 py-1.5 text-xs border border-slate-300 rounded-lg bg-white"
                    >
                      <option value="general">Gastos Generales</option>
                      <option value="personal">Gastos de Personal</option>
                    </select>
                  )}
                  <button
                    type="button"
                    onClick={() => handleSaveEdit(cat)}
                    disabled={isSaving || !editLabel.trim()}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white font-semibold cursor-pointer"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>Guardar</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setEditingId(null)}
                    className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 cursor-pointer"
                    aria-label="Cancelar edición"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              ) : (
                <>
                  <div className="min-w-0">
                    <div className="font-semibold text-slate-900 text-sm truncate">
                      {cat.label}
                    </div>
                    <div className="text-slate-500 mt-0.5 flex flex-wrap items-center gap-1.5">
                      {cat.type === 'expense' && (
                        <>
                          <span className="font-medium text-slate-600">
                            {cat.group === 'personal' ? 'Gastos de Personal' : 'Gastos Generales'}
                          </span>
                          <span aria-hidden="true">·</span>
                        </>
                      )}
                      <span className={cat.active ? 'text-emerald-700 font-medium' : 'text-slate-500'}>
                        {cat.active ? 'Activa' : 'Archivada'}
                      </span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono tabular-nums">
                        {usedCount} {usedCount === 1 ? 'movimiento' : 'movimientos'}
                      </span>
                      {cat.protected && (
                        <>
                          <span aria-hidden="true">·</span>
                          <span className="inline-flex items-center gap-1 text-amber-700 font-medium">
                            <Lock className="w-3 h-3" />
                            Base protegida (10% Sede)
                          </span>
                        </>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      disabled={!isAdmin || isSaving}
                      onClick={() => startEdit(cat)}
                      aria-label={`Renombrar ${cat.label}`}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer whitespace-nowrap"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>Editar</span>
                    </button>

                    {!cat.protected && (
                      <>
                        <button
                          type="button"
                          disabled={!isAdmin || isSaving}
                          onClick={() => handleToggleArchive(cat)}
                          title={
                            cat.active
                              ? 'Ocultar para nuevos registros conservando el historial'
                              : 'Volver a mostrar para nuevos registros'
                          }
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-slate-200 bg-white hover:bg-slate-50 text-slate-700 font-medium cursor-pointer whitespace-nowrap"
                        >
                          {cat.active ? (
                            <>
                              <Archive className="w-3.5 h-3.5 text-slate-500" />
                              <span>Archivar</span>
                            </>
                          ) : (
                            <>
                              <RotateCcw className="w-3.5 h-3.5 text-emerald-600" />
                              <span>Reactivar</span>
                            </>
                          )}
                        </button>

                        {usedCount === 0 && (
                          <button
                            type="button"
                            disabled={!isAdmin || isSaving}
                            onClick={() => handleDeleteUnused(cat)}
                            aria-label={`Eliminar ${cat.label}`}
                            title="Eliminar categoría sin movimientos"
                            className="p-1.5 rounded-lg text-slate-400 hover:text-rose-700 hover:bg-rose-50 transition-colors cursor-pointer"
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};
