<script setup lang="ts">
import type * as z from 'zod'
import { smartphoneSuppliers, tradeInConditions } from '~~/shared/constants/smartphones'
import { smartphoneStockFormSchema as schema, smartphoneTradeInSchema } from '~~/shared/validation/smartphones'
import type { FormSubmitEvent } from '@nuxt/ui'
import { formatSmartphoneIdentifier, normalizeSmartphoneIdentifier, tradeInOfferCents } from '~~/shared/utils/smartphones'
import { formatCurrency, getImeiWarning, isValidImei } from '~~/shared/utils/pos'
import type { SmartphoneImeiLookup } from '~~/shared/types/smartphones'
import type { SmartphoneStock } from '~/types'
import { getRequestErrorMessage } from '~/utils/request-error'

const props = withDefaults(defineProps<{
  item?: SmartphoneStock | null
  mode?: 'create' | 'edit' | 'trade-in'
  showTrigger?: boolean
}>(), {
  item: null,
  mode: 'create',
  showTrigger: true
})

const open = defineModel<boolean>('open', { default: false })
const toast = useToast()
const supplierItems: string[] = [...smartphoneSuppliers]

type Schema = z.output<typeof schema>

const state = reactive<Schema>({
  model: '',
  imei: '',
  capacity: '',
  supplier: '',
  stockedAt: ''
})

const isEditing = computed(() => props.mode === 'edit')
const isTradeIn = computed(() => props.mode === 'trade-in' || !!props.item?.tradeIn)
const buybackUrl = 'https://www.swisscom.ch/omni-buyback/?lang=fr'
const accepted = ref(false)
const conditions = [...tradeInConditions]
const condition = ref<typeof tradeInConditions[number]>()
const notes = ref('')
const readyForSale = ref(false)
const estimate = ref<number | null>(null)
const deduction = ref<number | null>(0)
const resale = ref<number | null>(null)
const tradeIn = computed(() => ({
  condition: condition.value,
  notes: notes.value,
  estimateCents: Math.round((estimate.value ?? 0) * 100),
  deductionCents: Math.round((deduction.value ?? 0) * 100),
  resaleCents: resale.value == null ? null : Math.round(resale.value * 100),
  readyForSale: readyForSale.value
}))
const offer = computed(() => tradeInOfferCents(tradeIn.value.estimateCents, tradeIn.value.deductionCents))
const validOffer = computed(() => smartphoneTradeInSchema.safeParse(tradeIn.value).success)
watch([offer, condition, () => state.imei, () => state.model, () => state.capacity], () => {
  accepted.value = false
})

function validateTradeIn() {
  if (isTradeIn.value && !normalizeSmartphoneIdentifier(state.imei)) {
    return [{ name: 'imei', message: 'Indiquez l’IMEI ou le numéro de série.' }]
  }
  return []
}

const imeiWarning = computed(() => /^\d+$/.test(normalizeSmartphoneIdentifier(state.imei)) ? getImeiWarning(state.imei) : null)
const lookupPending = ref(false)
const lookupResult = ref<SmartphoneImeiLookup | null>(null)
let lookupTimer: ReturnType<typeof setTimeout> | undefined
let lookupController: AbortController | undefined
let lookupVersion = 0
let modelVersion = 0
let automaticModel: string | null = null

const lookupMessage = computed(() => {
  if (/[a-z]/i.test(state.imei)) return 'Numéro de série : renseignez le modèle manuellement.'
  if (lookupPending.value) return 'Recherche du modèle…'
  const result = lookupResult.value
  if (!result) return 'Le modèle est recherché automatiquement à partir de l’IMEI.'
  if (result.status === 'found') {
    return state.model === result.model
      ? 'Modèle identifié. Vérifiez la capacité sur l’appareil.'
      : `Modèle identifié : ${result.model}.`
  }
  const messages = {
    not_found: 'Modèle non trouvé. Renseignez-le manuellement.',
    unavailable: 'Recherche momentanément indisponible. Renseignez le modèle manuellement.'
  }
  return messages[result.status]
})

function cancelLookup() {
  clearTimeout(lookupTimer)
  lookupController?.abort()
  lookupVersion += 1
  lookupPending.value = false
  lookupResult.value = null
}

function handleModelInput(value: string | number) {
  modelVersion += 1
  automaticModel = null
  state.model = String(value || '')
}

function applyDetectedModel() {
  if (lookupResult.value?.status !== 'found') return
  state.model = lookupResult.value.model
  automaticModel = state.model
}

async function lookupModel(imei: string, version: number, initialModelVersion: number) {
  lookupController = new AbortController()
  try {
    const result = await $fetch('/api/smartphone-stocks/imei-lookup', {
      method: 'POST',
      body: { imei },
      signal: lookupController.signal,
      retry: 0,
      timeout: 10_000
    })
    if (version !== lookupVersion || !open.value) return
    lookupResult.value = result
    if (result.status === 'found' && modelVersion === initialModelVersion && !state.model.trim()) {
      applyDetectedModel()
    }
  } catch {
    if (version === lookupVersion && open.value) lookupResult.value = { status: 'unavailable' }
  } finally {
    if (version === lookupVersion) lookupPending.value = false
  }
}

onBeforeUnmount(cancelLookup)

watch(() => open.value, (value) => {
  cancelLookup()
  accepted.value = false
  automaticModel = null
  modelVersion += 1
  if (!value) {
    return
  }

  state.model = props.item?.model || ''
  state.imei = formatSmartphoneIdentifier(props.item?.imei)
  state.capacity = props.item?.capacity || ''
  state.stockedAt = props.item?.stockedAt || new Date().toISOString().slice(0, 10)
  state.supplier = schema.shape.supplier.parse(props.item?.supplier || '')
  const saved = props.item?.tradeIn
  condition.value = saved?.condition
  notes.value = saved?.notes ?? ''
  estimate.value = saved ? saved.estimateCents / 100 : null
  deduction.value = saved ? saved.deductionCents / 100 : 0
  resale.value = saved?.resaleCents ? saved.resaleCents / 100 : null
  readyForSale.value = saved?.readyForSale ?? false
})

function handleImeiInput(value: string | number) {
  const previousImei = normalizeSmartphoneIdentifier(state.imei)
  state.imei = formatSmartphoneIdentifier(String(value || ''))
  const imei = normalizeSmartphoneIdentifier(state.imei)
  if (imei === previousImei) return
  cancelLookup()
  if (automaticModel !== null && state.model === automaticModel) state.model = ''
  automaticModel = null
  if (!open.value || !/^\d{15}$/.test(imei) || !isValidImei(imei)) return
  lookupPending.value = true
  const version = lookupVersion
  const initialModelVersion = modelVersion
  lookupTimer = setTimeout(() => lookupModel(imei, version, initialModelVersion), 450)
}

async function onSubmit(event: FormSubmitEvent<Schema>) {
  if (isTradeIn.value && (!validOffer.value || (!isEditing.value && !accepted.value))) return
  try {
    const payload = {
      ...event.data,
      tradeIn: isTradeIn.value ? smartphoneTradeInSchema.parse(tradeIn.value) : undefined,
      imei: normalizeSmartphoneIdentifier(event.data.imei) || ''
    }

    if (isEditing.value && props.item) {
      await $fetch('/api/smartphone-stocks', {
        method: 'PATCH',
        body: {
          id: props.item.id,
          ...payload
        }
      })

      toast.add({
        title: 'Smartphone mis à jour',
        description: `${payload.model} a été modifié.`,
        color: 'success'
      })
    } else {
      await $fetch('/api/smartphone-stocks', {
        method: 'POST',
        body: payload
      })

      toast.add({
        title: 'Smartphone ajouté',
        description: `${payload.model} a été ajouté au stock.`,
        color: 'success'
      })
    }

    open.value = false
    state.model = ''
    state.imei = ''
    state.capacity = ''
    state.stockedAt = ''
    state.supplier = ''
    await refreshNuxtData('smartphone-stocks')
  } catch (error) {
    const description = getRequestErrorMessage(error) || 'Impossible d’enregistrer le smartphone. Veuillez réessayer.'
    toast.add({
      title: 'Erreur',
      description,
      color: 'error'
    })
  }
}
</script>

<template>
  <USlideover
    v-model:open="open"
    :title="isTradeIn ? 'Reprise de smartphone' : isEditing ? 'Modifier le smartphone' : 'Nouveau smartphone'"
    :description="isEditing ? 'Modifier la fiche du smartphone en stock.' : isTradeIn ? 'Calculez l’offre avant de confirmer l’entrée en stock.' : 'Ajouter un smartphone reconditionné au stock Microwest.'"
    side="right"
    :ui="{ content: 'max-w-xl' }"
  >
    <slot>
      <UButton
        v-if="props.showTrigger"
        :aria-label="isTradeIn ? 'Reprise' : isEditing ? 'Modifier' : 'Nouveau smartphone'"
        :icon="isTradeIn ? 'i-lucide-repeat-2' : isEditing ? 'i-lucide-pencil' : 'i-lucide-plus'"
        :variant="isTradeIn ? 'subtle' : 'solid'"
      >
        <span v-if="isTradeIn">Reprise</span>
        <span v-else class="hidden sm:inline">{{ isEditing ? 'Modifier' : 'Nouveau smartphone' }}</span>
      </UButton>
    </slot>

    <template #body>
      <UForm
        :schema="schema"
        :validate="validateTradeIn"
        :state="state"
        class="grid grid-cols-2 gap-4"
        @submit="onSubmit"
      >
        <UFormField
          label="IMEI / N° de série"
          name="imei"
          class="col-span-2"
          :required="isTradeIn"
        >
          <div class="space-y-1">
            <div class="flex items-center gap-2">
              <UInput
                v-bind="posInputAttrs"
                :model-value="state.imei"
                :loading="lookupPending"
                class="min-w-0 flex-1"
                placeholder="IMEI ou numéro de série"
                inputmode="text"
                autocapitalize="characters"
                :spellcheck="false"
                @update:model-value="handleImeiInput"
              />
              <PosBarcodeScanner
                title="Scanner un IMEI ou un numéro de série"
                description="Scannez le code-barres IMEI ou le numéro de série de l’appareil."
                trigger-aria-label="Scanner un IMEI ou un numéro de série"
                @scanned="handleImeiInput"
              />
            </div>
            <p v-if="imeiWarning" class="text-xs text-warning">
              {{ imeiWarning }}
            </p>
            <p class="text-xs text-muted" role="status" aria-live="polite">
              {{ lookupMessage }}
            </p>
          </div>
        </UFormField>

        <UFormField label="Modèle" name="model">
          <UInput
            v-bind="posInputAttrs"
            :model-value="state.model"
            class="w-full"
            placeholder="iPhone 13 Pro"
            @update:model-value="handleModelInput"
          />
          <UButton
            v-if="lookupResult?.status === 'found' && state.model !== lookupResult.model"
            :label="`Utiliser ${lookupResult.model}`"
            variant="link"
            size="xs"
            class="px-0"
            @click="applyDetectedModel"
          />
        </UFormField>

        <UFormField label="Capacité" name="capacity">
          <UInput
            v-bind="posInputAttrs"
            v-model="state.capacity"
            class="w-full"
            placeholder="128 Go"
          />
        </UFormField>

        <UFormField v-if="!isTradeIn" label="Fournisseur" name="supplier">
          <USelect
            v-model="state.supplier"
            :items="supplierItems"
            placeholder="Choisir un fournisseur"
            class="w-full"
          />
        </UFormField>
        <UFormField v-else label="État de l’appareil" required>
          <USelect
            v-model="condition"
            :items="conditions"
            placeholder="Choisir l’état"
            class="w-full"
          />
        </UFormField>

        <UFormField label="Entrée en stock" name="stockedAt">
          <UInput
            v-bind="posInputAttrs"
            v-model="state.stockedAt"
            type="date"
            class="w-full"
          />
        </UFormField>

        <template v-if="isTradeIn">
          <UFormField label="Défauts et travaux à prévoir" class="col-span-2">
            <UTextarea
              v-model="notes"
              :rows="2"
              :maxlength="1000"
              placeholder="Ex. Batterie à remplacer, dos rayé"
              class="w-full"
            />
          </UFormField>

          <div class="col-span-2 space-y-3 border-y border-default py-3">
            <div class="flex flex-wrap items-center justify-between gap-2">
              <h3 class="font-semibold text-highlighted">
                Offre de reprise
              </h3>
              <UButton
                :to="buybackUrl"
                target="_blank"
                rel="noopener noreferrer"
                label="Swisscom Buyback"
                trailing-icon="i-lucide-external-link"
                variant="subtle"
                size="sm"
              />
            </div>
            <p class="text-xs text-muted">
              Saisissez votre estimation ou recopiez le montant proposé par Swisscom sans valider de vente sur leur site.
            </p>
            <div class="grid grid-cols-2 gap-4">
              <UFormField label="Estimation (CHF)" required>
                <PosMoneyInput
                  v-model="estimate"
                  :min="0"
                  :max="999999.99"
                  :step="0.01"
                  :increment="false"
                  :decrement="false"
                  placeholder="0.00"
                  class="w-full"
                />
              </UFormField>
              <UFormField label="Déduction (CHF)">
                <PosMoneyInput
                  v-model="deduction"
                  :min="0"
                  :max="999999.99"
                  :step="0.01"
                  :increment="false"
                  :decrement="false"
                  class="w-full"
                />
              </UFormField>
            </div>
            <p v-if="estimate && offer <= 0" class="text-sm text-error">
              La déduction doit être inférieure à l’estimation.
            </p>
            <div class="flex items-center justify-between rounded-lg bg-elevated px-3 py-2" aria-live="polite">
              <span class="text-sm font-medium">Offre Microwest</span>
              <strong class="text-xl tabular-nums text-highlighted">{{ offer > 0 ? formatCurrency(offer) : '—' }}</strong>
            </div>
          </div>
          <UFormField label="Prix de revente (CHF)">
            <PosMoneyInput
              v-model="resale"
              :min="0"
              :max="999999.99"
              :step="0.01"
              :increment="false"
              :decrement="false"
              placeholder="À définir"
              class="w-full"
            />
            <p v-if="resale === 0" class="text-xs text-error">
              Indiquez un prix positif ou laissez ce champ vide.
            </p>
          </UFormField>
          <USwitch v-model="readyForSale" label="Prêt à vendre" class="self-center" />
          <UCheckbox
            v-if="!isEditing"
            v-model="accepted"
            :disabled="!validOffer"
            class="col-span-2"
            label="Le client a accepté l’offre et remis l’appareil."
          />
        </template>
        <div class="col-span-2 flex justify-end gap-2">
          <UButton
            label="Annuler"
            color="neutral"
            variant="subtle"
            @click="open = false"
          />
          <UButton
            :label="isEditing ? 'Enregistrer' : isTradeIn ? 'Ajouter au stock' : 'Créer'"
            :disabled="isTradeIn && (!validOffer || (!isEditing && !accepted))"
            color="primary"
            variant="solid"
            type="submit"
          />
        </div>
      </UForm>
    </template>
  </USlideover>
</template>
