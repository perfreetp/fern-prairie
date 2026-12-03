<template>
  <div class="items-table-wrap" :style="{ fontSize: `calc(var(--font-size-md) * ${zoom})` }">
    <el-table :data="rows" :row-class-name="rowClass" border style="width:100%">
      <el-table-column type="index" label="#" width="46" fixed />
      <el-table-column label="装备" min-width="200">
        <template #default="{ row }">
          <div class="flex gap-xs">
            <span class="equip-swatch" :style="{ background: row.color, width:'26px', height:'26px', fontSize:'14px' }">
              {{ CATEGORY_MAP[row.category]?.icon }}
            </span>
            <div>
              <div style="font-weight:600">{{ row.name }}</div>
              <div class="muted" style="font-size:var(--font-size-sm)">{{ row.sku }} · {{ CATEGORY_MAP[row.category]?.label }}</div>
            </div>
          </div>
        </template>
      </el-table-column>
      <el-table-column label="单价" width="110" align="right">
        <template #default="{ row }"><span class="mono">{{ fmtPrice(row.price_cents) }}</span></template>
      </el-table-column>
      <el-table-column label="单重" width="90" align="right">
        <template #default="{ row }"><span class="mono">{{ fmtWeight(row.weight_g) }}</span></template>
      </el-table-column>
      <el-table-column label="数量" :width="readonly ? 70 : 140" align="center">
        <template #default="{ row }">
          <el-input-number v-if="!readonly" :model-value="row.qty" :min="1" :max="99" size="small"
                           @change="v => $emit('qty-change', row, v)" />
          <span v-else class="mono">×{{ row.qty }}</span>
        </template>
      </el-table-column>
      <el-table-column label="小计重量" width="110" align="right">
        <template #default="{ row }">
          <span class="mono" :class="{ 'text-danger': row.overWeight }" style="font-weight:600">
            {{ fmtWeight(row.weight_g * row.qty) }}
          </span>
          <el-tag v-if="row.overWeight" class="flag-tag" size="small" type="danger" effect="dark">超重</el-tag>
        </template>
      </el-table-column>
      <el-table-column label="小计金额" width="120" align="right">
        <template #default="{ row }">
          <span class="mono" :class="{ 'text-danger': row.overBudget }" style="font-weight:600">
            {{ fmtPrice(row.price_cents * row.qty) }}
          </span>
          <el-tag v-if="row.overBudget" class="flag-tag" size="small" type="danger" effect="dark">超预算</el-tag>
        </template>
      </el-table-column>
      <el-table-column v-if="showStatus" label="审核状态" min-width="180">
        <template #default="{ row }">
          <el-tag v-if="row.item_status === 'returned'" type="danger" size="small">已退回</el-tag>
          <el-tag v-else type="success" size="small" effect="plain">通过</el-tag>
          <div v-if="row.item_status === 'returned' && row.return_reason"
               class="text-danger" style="font-size:var(--font-size-sm);margin-top:4px">
            {{ row.return_reason }}
          </div>
        </template>
      </el-table-column>
      <el-table-column v-if="!readonly" label="操作" width="80" align="center" fixed="right">
        <template #default="{ row }">
          <el-button link type="danger" size="small" @click="$emit('remove', row)">移除</el-button>
        </template>
      </el-table-column>
    </el-table>
  </div>
</template>

<script setup>
import { computed } from 'vue';
import { CATEGORY_MAP, fmtWeight, fmtPrice } from '../utils/format.js';

const props = defineProps({
  items: { type: Array, default: () => [] },
  weightLimit: { type: Number, default: Infinity },
  budgetLimit: { type: Number, default: Infinity },
  readonly: { type: Boolean, default: false },
  showStatus: { type: Boolean, default: false },
  zoom: { type: Number, default: 1 },
});
defineEmits(['qty-change', 'remove']);

/**
 * 超限标记：按行累计，累计重量/金额越过上限的行即为“超限项”，
 * 在表格中以红色行底 + 标签明确标出。
 */
const rows = computed(() => {
  let cumW = 0, cumP = 0;
  return props.items.map(i => {
    cumW += i.weight_g * i.qty;
    cumP += i.price_cents * i.qty;
    return { ...i, overWeight: cumW > props.weightLimit, overBudget: cumP > props.budgetLimit };
  });
});

function rowClass({ row }) {
  return row.overWeight || row.overBudget ? 'row-over-weight' : '';
}
</script>

<style scoped>
.items-table-wrap { overflow-x: auto; }
</style>
