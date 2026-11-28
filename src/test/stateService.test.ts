import * as assert from 'assert';
import * as vscode from 'vscode';
import { StateService } from '../services/StateService';

function createMemento(initialState: Record<string, unknown> = {}) {
    const values = new Map(Object.entries(initialState));
    const memento = {
        keys: () => Array.from(values.keys()),
        get<T>(key: string, defaultValue?: T): T | undefined {
            const value = values.get(key);
            return value === undefined
                ? defaultValue
                : value as T;
        },
        update: async (key: string, value: unknown) => {
            if (value === undefined) {
                values.delete(key);
            } else {
                values.set(key, value);
            }
        }
    } as unknown as vscode.Memento;

    return { memento, values };
}

suite('StateService Tests', () => {
    test('initialization resets persisted state when the version differs', async () => {
        const { memento, values } = createMemento({
            stateVersion: 1,
            tagUsage: { alpha: 3 },
            expandedItems: ['tag:user:alpha'],
            sortStates: {
                'tag:user:alpha': { key: 'mtime', order: 'desc' }
            }
        });

        await new StateService(memento).initialize();

        assert.strictEqual(values.get('stateVersion'), 0);
        assert.deepStrictEqual(values.get('tagUsage'), {});
        assert.deepStrictEqual(values.get('expandedItems'), []);
        assert.deepStrictEqual(values.get('sortStates'), {});
    });

    test('initialization preserves data when the version matches', async () => {
        const storedTagUsage = { alpha: 3 };
        const { memento, values } = createMemento({
            stateVersion: 0,
            tagUsage: storedTagUsage,
            expandedItems: ['tag:user:alpha']
        });

        await new StateService(memento).initialize();

        assert.strictEqual(values.get('tagUsage'), storedTagUsage);
        assert.deepStrictEqual(values.get('expandedItems'), ['tag:user:alpha']);
    });

    test('session sort states stay in memory and do not persist', async () => {
        const { memento, values } = createMemento();
        const stateService = new StateService(memento);
        const sessionSort = { key: 'mtime' as const, order: 'desc' as const };

        await stateService.updateSortState('preview', sessionSort, false);

        assert.deepStrictEqual(
            stateService.getSortState('preview', false),
            sessionSort
        );
        assert.strictEqual(values.has('sortStates'), false);
        assert.deepStrictEqual(
            new StateService(memento).getSortState('preview', false),
            { key: 'title', order: 'asc' }
        );
    });

    test('expanded-state cleanup keeps section keys and existing tags only', async () => {
        const { memento } = createMemento({
            expandedItems: [
                'section:system',
                'tag:user:alpha',
                'tag:user:removed'
            ]
        });
        const stateService = new StateService(memento);

        await stateService.cleanupExpandedTagItems(
            new Set(['tag:user:alpha'])
        );

        assert.deepStrictEqual(stateService.getExpandedItems(), [
            'section:system',
            'tag:user:alpha'
        ]);
    });

    test('sort-state cleanup removes keys that no longer exist', async () => {
        const { memento } = createMemento({
            sortStates: {
                'tag:user:alpha': { key: 'mtime', order: 'desc' },
                'tag:user:removed': { key: 'ctime', order: 'asc' }
            }
        });
        const stateService = new StateService(memento);

        await stateService.cleanupSortStates(
            new Set(['tag:user:alpha'])
        );

        assert.deepStrictEqual(
            stateService.getSortState('tag:user:alpha', true),
            { key: 'mtime', order: 'desc' }
        );
        assert.deepStrictEqual(
            stateService.getSortState('tag:user:removed', true),
            { key: 'title', order: 'asc' }
        );
    });
});
