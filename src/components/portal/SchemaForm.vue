<script setup lang="ts">
import { computed } from 'vue'
import SchemaField from '@/components/portal/SchemaField.vue'
import { makeContext, normalize, type Defs, type ModuleRefs, type PolymorphicMap, type Schema } from '@/features/portal/schemaForm'

// A form for one JSON schema object (a constraint, a merit, a target class, the parameters of a script). Knows nothing of
// the app: schema and value come in, the whole changed value goes out. What is shown is the value as the portal's form
// would hand it back (missing fields filled with their defaults, fields the form doesn't know kept), so the caller
// compares against `normalize(schema, ctx, value)` too if it wants to know whether anything changed.
const props = defineProps<{
  schema: Schema
  // The schema document's `$defs`, if it isn't in the schema itself.
  defs?: Defs
  polymorphic?: PolymorphicMap
  moduleRefs?: ModuleRefs
  // Fields that are not shown and never changed (`class` of a target, say).
  ignored?: string[]
  // What the portal found wrong, by `errorKey` of a field's path: shown under the field.
  errors?: Record<string, string[]>
}>()
const model = defineModel<Record<string, unknown>>({ required: true })

const ctx = computed(() =>
  makeContext((props.defs ?? (props.schema.$defs as Defs | undefined)) ?? {}, {
    polymorphic: props.polymorphic,
    moduleRefs: props.moduleRefs,
    ignored: new Set(props.ignored),
    errors: props.errors,
  }),
)
const shown = computed(() => normalize(props.schema, ctx.value, model.value))
</script>

<template>
  <SchemaField plain :path="[]" :model-value="shown" :schema="{ ...schema, type: schema.type ?? 'object' }" :ctx="ctx" @update:model-value="model = $event as Record<string, unknown>" />
</template>
