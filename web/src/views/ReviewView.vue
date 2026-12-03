<template>
  <div class="review-layout">
    <!-- 待审核队列 -->
    <div class="panel queue-panel">
      <h2 class="panel-title">待审核 <el-tag type="warning" effect="dark" size="small">{{ queue.length }}</el-tag></h2>
      <el-empty v-if="!queue.length && !loading" description="没有待审核的搭配单" :image-size="80" />
      <div
        v-for="p in queue" :key="p.id"
        class="queue-item"
        :class="{ active: current?.id === p.id }"
        @click="select(p.id)"
      >
        <div class="flex gap-xs">
          <b>{{ p.code }}</b>
          <el-tag size="small" effect="plain">v{{ p.version }}</el-tag>
        </div>
        <div class="muted" style="font-size:var(--font-size-sm)">{{ p.title }}</div>
        <div class="muted" style="font-size:var(--font-size-sm)">
          {{ p.stylist }} · {{ fmtTime(p.updated_at) }}
        </div>
        <div class="flex gap-xs mt-sm">
          <el-tag v-if="p.total_weight_g > p.weight_limit_g" size="small" type="danger">超重</el-tag>
          <el-tag v-if="p.total_price_cents > p.budget_limit_cents" size="small" type="danger">超预算</el-tag>
        </div>
      </div>
    </div>

    <!-- 审核详情 -->
    <div class="grow" style="min-width:0">
      <el-empty v-if="!current && !loading" description="从左侧选择一张待审核单" />
      <template v-if="current">
        <div class="panel">
          <div class="flex gap-sm wrap">
            <div class="grow">
              <div class="flex gap-sm wrap">
                <h2 class="panel-title" style="margin:0">{{ current.code }} 《{{ current.title }}》</h2>
                <el-tag effect="plain">v{{ current.version }}</el-tag>
              </div>
              <div class="muted mt-sm" style="font-size:var(--font-size-sm)">
                搭配师 {{ current.stylist }} · {{ current.capacity }} 人 · {{ SEASON_MAP[current.season_level] }}
              </div>
            </div>
            <template v-if="user.isManager">
              <el-button type="success" :loading="acting" @click="approve">整单通过</el-button>
              <el-button type="danger" plain :loading="acting" @click="returnAllDialog = true">整单退回</el-button>
            </template>
            <el-tag v-else type="info">仅店长可审核</el-tag>
          </div>

          <div class="stat-row mt-md">
            <div class="stat-chip" :class="{ 'is-over': current.total_weight_g > current.weight_limit_g }">
              <div class="stat-label">整单重量 / 上限</div>
              <div class="stat-value mono">{{ fmtWeight(current.total_weight_g) }} / {{ fmtWeight(current.weight_limit_g) }}</div>
            </div>
            <div class="stat-chip" :class="{ 'is-over': current.total_price_cents > current.budget_limit_cents }">
              <div class="stat-label">整单预算 / 上限</div>
              <div class="stat-value mono">{{ fmtPrice(current.total_price_cents) }} / {{ fmtPrice(current.budget_limit_cents) }}</div>
            </div>
          </div>
        </div>

        <!-- 对比快照 -->
        <div class="panel">
          <div class="flex gap-sm wrap mb-sm">
            <h3 class="panel-title grow" style="margin:0">
              对比快照
              <span v-if="versionData?.diff" class="muted" style="font-size:var(--font-size-sm)">
                v{{ versionData.diff.prev_version }} → v{{ current.version }}
              </span>
              <span v-else class="muted" style="font-size:var(--font-size-sm)">首个版本，无历史对比</span>
            </h3>
            <el-select
              :model-value="ui.compareVersion ?? current.version"
              size="small" style="width:130px"
              @change="v => { ui.setCompareVersion(v); loadVersion(v); }"
            >
              <el-option v-for="v in versions" :key="v.version" :value="v.version" :label="`版本 v${v.version}`" />
            </el-select>
            <el-button-group>
              <el-button size="small" @click="ui.setCompareZoom(ui.compareZoom - 0.1)">A-</el-button>
              <el-button size="small" @click="ui.setCompareZoom(1)">{{ Math.round(ui.compareZoom * 100) }}%</el-button>
              <el-button size="small" @click="ui.setCompareZoom(ui.compareZoom + 0.1)">A+</el-button>
            </el-button-group>
          </div>

          <!-- 参数对比 -->
          <div v-if="metaChanges.length" class="mb-sm">
            <el-tag v-for="c in metaChanges" :key="c" size="small" type="warning" effect="light" class="flag-tag">{{ c }}</el-tag>
          </div>

          <!-- 可横向滑动的对比表（平板档重点） -->
          <div class="snapshot-scroll" :style="{ fontSize: `calc(var(--font-size-md) * ${ui.compareZoom})` }">
            <el-table
              :data="compareRows"
              border
              row-key="equipment_id"
              :row-class-name="compareRowClass"
              @selection-change="onCompareCheck"
              ref="compareTable"
            >
              <el-table-column type="selection" width="44" fixed reserve-selection :selectable="r => !r.removed" />
              <el-table-column label="装备" min-width="200" fixed>
                <template #default="{ row }">
                  <b>{{ row.name }}</b>
                  <div class="muted" style="font-size:var(--font-size-sm)">{{ row.sku }}</div>
                </template>
              </el-table-column>
              <el-table-column label="变更" width="108" align="center">
                <template #default="{ row }">
                  <el-tag v-if="row.added" size="small" type="success">新增</el-tag>
                  <el-tag v-else-if="row.removed" size="small" type="info">移除</el-tag>
                  <el-tag v-else-if="row.qtyChanged" size="small" type="warning">数量 {{ row.prev_qty }}→{{ row.qty }}</el-tag>
                  <el-tag v-else size="small" effect="plain">不变</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="数量" width="70" align="center">
                <template #default="{ row }"><span class="mono">×{{ row.qty }}</span></template>
              </el-table-column>
              <el-table-column label="重量小计" width="120" align="right">
                <template #default="{ row }">
                  <span class="mono" :class="{ 'text-danger': row.overWeight }">{{ fmtWeight(row.weight_g * row.qty) }}</span>
                  <el-tag v-if="row.overWeight" class="flag-tag" size="small" type="danger" effect="dark">超重</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="金额小计" width="130" align="right">
                <template #default="{ row }">
                  <span class="mono" :class="{ 'text-danger': row.overBudget }">{{ fmtPrice(row.price_cents * row.qty) }}</span>
                  <el-tag v-if="row.overBudget" class="flag-tag" size="small" type="danger" effect="dark">超预算</el-tag>
                </template>
              </el-table-column>
              <el-table-column label="退回原因（逐项退回时填写）" min-width="220">
                <template #default="{ row }">
                  <el-input
                    v-if="!row.removed"
                    v-model="returnReasons[row.equipment_id]"
                    size="small"
                    placeholder="勾选后填写退回原因"
                  />
                </template>
              </el-table-column>
            </el-table>
          </div>

          <div v-if="user.isManager" class="flex gap-sm mt-md wrap">
            <el-button
              type="danger"
              :disabled="!checkedRows.length"
              :loading="acting"
              @click="returnSelected"
            >
              退回勾选项（{{ checkedRows.length }}）
            </el-button>
            <span class="muted" style="font-size:var(--font-size-sm)">
              勾选装备并填写原因后可逐项退回；退回后搭配师将改版重提，版本号 +1
            </span>
          </div>
        </div>

        <!-- 明细（含已退回状态） -->
        <div class="panel">
          <h3 class="panel-title">当前明细</h3>
          <ItemsTable
            :items="current.items"
            :weight-limit="current.weight_limit_g"
            :budget-limit="current.budget_limit_cents"
            readonly
            show-status
            :zoom="ui.compareZoom"
          />
        </div>
      </template>
    </div>

    <!-- 整单退回 -->
    <el-dialog v-model="returnAllDialog" title="整单退回" width="min(440px, 94vw)">
      <el-input v-model="returnAllReason" type="textarea" :rows="3" placeholder="请写明整单退回原因（必填）" />
      <template #footer>
        <el-button @click="returnAllDialog = false">取消</el-button>
        <el-button type="danger" :loading="acting" @click="returnAll">确认退回</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted, nextTick } from 'vue';
import { ElMessage } from 'element-plus';
import { api } from '../api.js';
import { useUiStore } from '../stores/ui.js';
import { useUserStore } from '../stores/user.js';
import ItemsTable from '../components/ItemsTable.vue';
import { SEASON_MAP, fmtWeight, fmtPrice, fmtTime } from '../utils/format.js';

const ui = useUiStore();
const user = useUserStore();

const queue = ref([]);
const current = ref(null);
const versions = ref([]);
const versionData = ref(null);
const loading = ref(false);
const acting = ref(false);
const compareTable = ref();
const checkedRows = ref([]);
const returnReasons = ref({});
const returnAllDialog = ref(false);
const returnAllReason = ref('');

async function loadQueue(keepId) {
  loading.value = true;
  try {
    queue.value = await api.listPlans('pending');
    const target = keepId ?? queue.value[0]?.id;
    if (target && queue.value.some(p => p.id === target)) await select(target);
    else if (queue.value.length) await select(queue.value[0].id);
    else { current.value = null; versionData.value = null; }
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

async function select(id) {
  current.value = await api.getPlan(id);
  versions.value = await api.listVersions(id);
  returnReasons.value = {};
  const v = ui.compareVersion && versions.value.some(x => x.version === ui.compareVersion)
    ? ui.compareVersion
    : current.value.version;
  await loadVersion(v);
  // 恢复上次的勾选状态
  await nextTick();
  restoreChecked();
}

async function loadVersion(v) {
  if (!current.value) return;
  versionData.value = await api.getVersion(current.value.id, v);
  ui.setCompareVersion(v);
}

/** 对比行：当前版本 ∪ 上一版本，带 diff 标记与超限标记 */
const compareRows = computed(() => {
  const vd = versionData.value;
  if (!vd) return [];
  const cur = vd.snapshot.items;
  const prev = vd.prev?.items || [];
  const prevMap = new Map(prev.map(i => [i.equipment_id, i]));
  const curMap = new Map(cur.map(i => [i.equipment_id, i]));
  const union = [];
  const limitW = current.value.weight_limit_g;
  const limitB = current.value.budget_limit_cents;
  let cumW = 0, cumP = 0;

  for (const i of cur) {
    cumW += i.weight_g * i.qty;
    cumP += i.price_cents * i.qty;
    const p = prevMap.get(i.equipment_id);
    union.push({
      ...i,
      added: !p,
      removed: false,
      qtyChanged: p && p.qty !== i.qty,
      prev_qty: p?.qty,
      overWeight: cumW > limitW,
      overBudget: cumP > limitB,
    });
  }
  for (const i of prev) {
    if (!curMap.has(i.equipment_id)) {
      union.push({ ...i, added: false, removed: true, qtyChanged: false, overWeight: false, overBudget: false });
    }
  }
  return union;
});

/** 参数级变更提示 */
const metaChanges = computed(() => {
  const vd = versionData.value;
  if (!vd?.prev || !current.value) return [];
  const out = [];
  const pm = vd.prev.meta, m = vd.snapshot.meta;
  if (pm.capacity !== m.capacity) out.push(`适用人数 ${pm.capacity}→${m.capacity}`);
  if (pm.season_level !== m.season_level) out.push(`季节档位 ${SEASON_MAP[pm.season_level]}→${SEASON_MAP[m.season_level]}`);
  if (pm.weight_limit_g !== m.weight_limit_g) out.push(`重量上限 ${fmtWeight(pm.weight_limit_g)}→${fmtWeight(m.weight_limit_g)}`);
  if (pm.budget_limit_cents !== m.budget_limit_cents) out.push(`预算上限 ${fmtPrice(pm.budget_limit_cents)}→${fmtPrice(m.budget_limit_cents)}`);
  return out;
});

function compareRowClass({ row }) {
  if (row.removed) return 'row-removed';
  if (row.overWeight || row.overBudget) return 'row-over-weight';
  return '';
}

function onCompareCheck(rows) {
  checkedRows.value = rows;
  ui.setCompareChecked(rows.map(r => r.equipment_id));
}

function restoreChecked() {
  if (!compareTable.value) return;
  compareTable.value.clearSelection();
  for (const row of compareRows.value) {
    if (ui.compareChecked.includes(row.equipment_id)) {
      compareTable.value.toggleRowSelection(row, true);
    }
  }
}

async function approve() {
  acting.value = true;
  try {
    await api.approvePlan(current.value.id, user.name);
    ElMessage.success('已整单通过');
    window.dispatchEvent(new Event('campfit:pending-changed'));
    await loadQueue();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    acting.value = false;
  }
}

async function returnSelected() {
  const items = checkedRows.value.map(r => ({
    equipment_id: r.equipment_id,
    reason: (returnReasons.value[r.equipment_id] || '').trim(),
  }));
  const missing = items.filter(i => !i.reason);
  if (missing.length) {
    ElMessage.warning(`还有 ${missing.length} 个勾选项未填写退回原因`);
    return;
  }
  acting.value = true;
  try {
    await api.returnPlan(current.value.id, { actor: user.name, items });
    ElMessage.success('已逐项退回');
    ui.setCompareChecked([]);
    window.dispatchEvent(new Event('campfit:pending-changed'));
    await loadQueue();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    acting.value = false;
  }
}

async function returnAll() {
  if (!returnAllReason.value.trim()) { ElMessage.warning('请填写整单退回原因'); return; }
  acting.value = true;
  try {
    await api.returnPlan(current.value.id, { actor: user.name, reason: returnAllReason.value.trim() });
    ElMessage.success('已整单退回');
    returnAllDialog.value = false;
    returnAllReason.value = '';
    ui.setCompareChecked([]);
    window.dispatchEvent(new Event('campfit:pending-changed'));
    await loadQueue();
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    acting.value = false;
  }
}

onMounted(() => loadQueue());
</script>

<style scoped>
.review-layout {
  display: grid;
  grid-template-columns: 300px minmax(0, 1fr);
  gap: var(--space-md);
  align-items: start;
}
.queue-panel { position: sticky; top: calc(56px + var(--space-md)); max-height: calc(100vh - 100px); overflow-y: auto; }
.queue-item {
  padding: var(--space-sm);
  border: 1px solid var(--color-border);
  border-radius: var(--radius-sm);
  margin-bottom: var(--space-xs);
  cursor: pointer;
  transition: border-color 0.2s ease, background-color 0.2s ease;
}
.queue-item:hover { border-color: var(--color-primary); }
.queue-item.active { border-color: var(--color-primary); background: var(--color-primary-soft); }

:deep(.row-removed td) { opacity: 0.55; text-decoration: line-through; }

@media (max-width: 1024px) {
  .review-layout { grid-template-columns: 1fr; }
  .queue-panel { position: static; max-height: none; }
}
</style>
