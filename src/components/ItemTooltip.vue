<script setup lang="ts">
import { onUnmounted, ref } from 'vue'

defineProps<{
  itemId: string
}>()

const triggerRef = ref<HTMLElement | null>(null)
const isOpen = ref(false)
const posX = ref(0)
const posY = ref(0)
const placeBelow = ref(false)

function updatePosition() {
  const el = triggerRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const centerX = rect.left + rect.width / 2
  const padding = Math.min(140, window.innerWidth / 2)
  posX.value = Math.max(padding, Math.min(window.innerWidth - padding, centerX))

  if (rect.top < 64) {
    placeBelow.value = true
    posY.value = rect.bottom + 8
  } else {
    placeBelow.value = false
    posY.value = rect.top - 8
  }
}

function show() {
  updatePosition()
  isOpen.value = true
  window.addEventListener('scroll', hide, { capture: true, passive: true })
}

function hide() {
  if (!isOpen.value) return
  isOpen.value = false
  window.removeEventListener('scroll', hide, { capture: true })
}

onUnmounted(() => {
  window.removeEventListener('scroll', hide, { capture: true })
})
</script>

<template>
  <span
    ref="triggerRef"
    class="item-tooltip-trigger"
    tabindex="0"
    :aria-label="itemId"
    @mouseenter="show"
    @mouseleave="hide"
    @focus="show"
    @blur="hide"
  >
    <slot />
    <Teleport to="body">
      <div
        v-if="isOpen"
        class="item-tooltip-bubble"
        :class="{ below: placeBelow }"
        role="tooltip"
        :style="{ left: `${posX}px`, top: `${posY}px` }"
      >
        <span class="tooltip-label">Item ID</span>
        <code class="tooltip-id mono">{{ itemId }}</code>
      </div>
    </Teleport>
  </span>
</template>

<style scoped>
.item-tooltip-trigger {
  display: inline-block;
  max-width: 100%;
  cursor: help;
  text-decoration-line: underline;
  text-decoration-style: dotted;
  text-decoration-color: rgba(217, 174, 91, 0.35);
  text-underline-offset: 3px;
}

.item-tooltip-trigger:hover,
.item-tooltip-trigger:focus-visible {
  text-decoration-color: var(--accent-gold);
  outline: none;
}
</style>

<style>
.item-tooltip-bubble {
  position: fixed;
  z-index: 9999;
  transform: translate(-50%, -100%);
  display: flex;
  flex-direction: column;
  gap: 2px;
  max-width: min(460px, calc(100vw - 24px));
  padding: 7px 10px;
  border-radius: 8px;
  background: #0d111a;
  border: 1px solid rgba(217, 174, 91, 0.45);
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.55);
  pointer-events: none;
  animation: item-tooltip-fade 0.1s ease-out;
}

.item-tooltip-bubble.below {
  transform: translate(-50%, 0);
}

.item-tooltip-bubble .tooltip-label {
  font-size: 9.5px;
  font-weight: 700;
  letter-spacing: 0.06em;
  text-transform: uppercase;
  color: #9aa7bd;
}

.item-tooltip-bubble .tooltip-id {
  font-size: 11.5px;
  color: #e7c072;
  word-break: break-all;
}

@keyframes item-tooltip-fade {
  from {
    opacity: 0;
  }
  to {
    opacity: 1;
  }
}
</style>
