<script setup lang="ts">
import { ref, watch } from 'vue'
import SchemaField from '@/components/portal/SchemaField.vue'
import { normalize, type FormContext, type Schema } from '@/features/portal/schemaForm'

// A map (`dict[str, X]`) as rows of name and value. The rows are kept as a list so that a row with no name yet, or a
// name that is there twice, can exist while the user types; the value is the map of the rows with a name (the last of
// two equal names wins, which is flagged).
const props = defineProps<{ valueSchema: Schema; ctx: FormContext }>()
const model = defineModel<Record<string, unknown>>({ required: true })

type Row = { id: number; key: string; value: unknown }
let nextId = 0
const rowsOf = (map: Record<string, unknown>): Row[] => Object.entries(map).map(([key, value]) => ({ id: nextId++, key, value }))

const rows = ref<Row[]>(rowsOf(model.value))
const mapOf = (list: Row[]): Record<string, unknown> => Object.fromEntries(list.filter((r) => r.key).map((r) => [r.key, r.value]))

// A new value from outside replaces the rows, a value that the rows made themselves doesn't.
watch(model, (value) => {
  if (JSON.stringify(value) !== JSON.stringify(mapOf(rows.value))) rows.value = rowsOf(value)
})

function commit(): void {
  model.value = mapOf(rows.value)
}

function add(): void {
  rows.value.push({ id: nextId++, key: '', value: normalize(props.valueSchema, props.ctx, undefined) })
  commit()
}

function remove(id: number): void {
  rows.value = rows.value.filter((r) => r.id !== id)
  commit()
}

const duplicate = (row: Row): boolean => !!row.key && rows.value.filter((r) => r.key === row.key).length > 1
</script>

<template>
  <div>
    <div class="d-flex flex-column gap-2 mb-2">
      <div v-for="row in rows" :key="row.id" class="border rounded p-2">
        <div class="d-flex gap-2 mb-2">
          <input
            v-model="row.key"
            class="form-control"
            :class="{ 'is-invalid': duplicate(row) }"
            style="min-height: 44px"
            placeholder="name"
            autocomplete="off"
            autocapitalize="off"
            aria-label="Name"
            @input="commit"
          />
          <button type="button" class="btn btn-outline-danger" style="min-width: 44px; min-height: 44px" aria-label="Remove" @click="remove(row.id)">
            <i class="bi bi-dash-lg"></i>
          </button>
        </div>
        <div v-if="duplicate(row)" class="text-danger small mb-2">Name "{{ row.key }}" is there twice, only the last one is kept.</div>
        <SchemaField v-model="row.value" :schema="valueSchema" :ctx="ctx" @update:model-value="commit" />
      </div>
    </div>
    <button type="button" class="btn btn-outline-secondary" style="min-height: 44px" @click="add"><i class="bi bi-plus-lg"></i> Add</button>
  </div>
</template>
