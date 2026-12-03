<template>
  <div v-loading="loading">
    <template v-if="plan">
      <!-- 头部：状态 + 操作 -->
      <div class="panel flex gap-sm wrap">
        <div class="grow">
          <div class="flex gap-sm wrap">
            <h2 class="panel-title" style="margin:0">{{ plan.code }}</h2>
            <el-tag :type="STATUS_MAP[plan.status].type" effect="dark">{{ STATUS_MAP[plan.status].label }}</el-tag>
            <el-tag effect="plain">v{{ plan.version }}</el-tag>
          </div>
          <div class="muted mt-sm" style="font-size:var(--font-size-sm)">
            搭配师：{{ plan.stylist }} · 更新于 {{ fmtTime(plan.updated_at) }}
          </div>
        </div>
        <el-button @click="showTimeline = true">版本与时间线</el-button>
        <template v-if="editable">
          <el-button :loading="saving" @click="save(false)">保存草稿</el-button>
          <el-button type="primary" :loading="saving" :disabled="!items.length" @click="save(true)">
            {{ plan.status === 'returned' ? '改版重提' : '提交审核' }}
          </el-button>
        </template>
      </div>

      <!-- 退回提示 -->
      <el-alert v-if="returnedItems.length" type="error" class="mt-md" :closable="false"
                :title="`本单有 ${returnedItems.length} 项被店长退回，请调整后改版重提`" />

      <!-- 参数 + 实时统计 -->
      <div class="panel mt-md">
        <h3 class="panel-title">搭配参数</h3>
        <el-form label-width="96px" :disabled="!editable" class="flex wrap gap-sm" label-position="left">
          <el-form-item label="单标题" style="min-width:260px">
            <el-input v-model="form.title" />
          </el-form-item>
          <el-form-item label="适用人数">
            <el-input-number v-model="form.capacity" :min="1" :max="20" />
          </el-form-item>
          <el-form-item label="季节档位">
            <el-select v-model="form.season_level" style="width:130px">
              <el-option v-for="(l, v) in SEASON_MAP" :key="v" :value="Number(v)" :label="l" />
            </el-select>
          </el-form-item>
          <el-form-item label="重量上限">
            <el-input-number v-model="form.weight_limit_g" :min="1000" :max="100000" :step="500" />
            <span class="muted" style="margin-left:6px">g</span>
          </el-form-item>
          <el-form-item label="预算上限">
            <el-input-number v-model="budgetYuan" :min="0" :max="1000000" :step="100" />
            <span class="muted" style="margin-left:6px">元</span>
          </el-form-item>
        </el-form>

        <div class="stat-row mt-sm">
          <div class="stat-chip" :class="{ 'is-over': overWeight }">
            <div class="stat-label">整单重量 / 上限</div>
            <div class="stat-value mono">{{ fmtWeight(totals.weight) }} / {{ fmtWeight(form.weight_limit_g) }}</div>
          </div>
          <div class="stat-chip" :class="{ 'is-over': overBudget }">
            <div class="stat-label">整单预算 / 上限</div>
            <div class="stat-value mono">{{ fmtPrice(totals.price) }} / {{ fmtPrice(form.budget_limit_cents) }}</div>
          </div>
          <div class="stat-chip" :class="{ 'is-over': capacityShort }">
            <div class="stat-label">帐篷容纳 / 适用人数</div>
            <div class="stat-value mono">{{ tentCapacity }} / {{ form.capacity }} 人</div>
          </div>
          <div class="stat-chip" :class="{ 'is-over': seasonWeak }">
            <div class="stat-label">季节档位校验</div>
            <div class="stat-value">{{ seasonWeak ? '有装备档位不足' : '满足' }}</div>
          </div>
        </div>
      </div>

      <!-- 明细 -->
      <div class="panel mt-md">
        <div class="flex gap-sm wrap mb-sm">
          <h3 class="panel-title grow" style="margin:0">搭配明细（{{ items.length }}）</h3>
          <el-button-group>
            <el-button size="small" @click="ui.setPlanTableZoom(ui.planTableZoom - 0.1)">A-</el-button>
            <el-button size="small" @click="ui.setPlanTableZoom(1)">{{ Math.round(ui.planTableZoom * 100) }}%</el-button>
            <el-button size="small" @click="ui.setPlanTableZoom(ui.planTableZoom + 0.1)">A+</el-button>
          </el-button-group>
          <el-select v-if="editable" v-model="pickId" filterable placeholder="＋ 从装备库添加"
                     style="width:240px" @change="addItem">
            <el-option v-for="e in catalog" :key="e.id" :value="e.id"
                       :label="`${e.name}（${fmtWeight(e.weight_g)} / ${fmtPrice(e.price_cents)}）`">
              <span>{{ e.name }}</span>
              <el-tag v-if="e.occupied_by?.length" size="small" type="warning" style="float:right">
                占用 {{ e.occupied_by.length }}
              </el-tag>
            </el-option>
          </el-select>
        </div>
        <ItemsTable
          :items="items"
          :weight-limit="form.weight_limit_g"
          :budget-limit="form.budget_limit_cents"
          :readonly="!editable"
          :show-status="true"
          :zoom="ui.planTableZoom"
          @qty-change="onQty"
          @remove="onRemove"
        />
      </div>

      <!-- 时间线抽屉 -->
      <el-drawer v-model="showTimeline" title="版本与操作时间线" size="min(480px, 92vw)">
        <h4 style="margin-top:0">版本快照</h4>
        <el-timeline>
          <el-timeline-item v-for="v in versions" :key="v.id"
                            :type="v.version === plan.version ? 'primary' : ''"
                            :timestamp="fmtTime(v.created_at)">
            <b>v{{ v.version }}</b> · {{ v.changed_by }} · {{ v.change_note || '—' }}
          </el-timeline-item>
        </el-timeline>
        <h4>操作记录</h4>
        <el-timeline>
          <el-timeline-item v-for="e in events" :key="e.id" :timestamp="fmtTime(e.created_at)">
            <el-tag size="small" effect="plain">v{{ e.version }}</el-tag>
            {{ e.actor }} · {{ actionLabel(e.action) }} · {{ e.detail }}
          </el-timeline-item>
        </el-timeline>
      </el-drawer>
    </template>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElMessage, ElMessageBox } from 'element-plus';
import { api } from '../api.js';
import { useUiStore } from '../stores/ui.js';
import { useUserStore } from '../stores/user.js';
import ItemsTable from '../components/ItemsTable.vue';
import { STATUS_MAP, SEASON_MAP, fmtWeight, fmtPrice, fmtTime } from '../utils/format.js';

const route = useRoute();
const router = useRouter();
const ui = useUiStore();
const user = useUserStore();

const plan = ref(null);
const items = ref([]);
const catalog = ref([]);
const versions = ref([]);
const events = ref([]);
const loading = ref(true);
const saving = ref(false);
const pickId = ref(null);
const showTimeline = ref(false);

const form = ref({ title: '', capacity: 2, season_level: 3, weight_limit_g: 20000, budget_limit_cents: 600000 });

const editable = computed(() => plan.value && ['draft', 'returned'].includes(plan.value.status));
const returnedItems = computed(() => items.value.filter(i => i.item_status === 'returned'));

const totals = computed(() => ({
  weight: items.value.reduce((s, i) => s + i.weight_g * i.qty, 0),
  price: items.value.reduce((s, i) => s + i.price_cents * i.qty, 0),
}));
const overWeight = computed(() => totals.value.weight > form.value.weight_limit_g);
const overBudget = computed(() => totals.value.price > form.value.budget_limit_cents);
const tentCapacity = computed(() =>
  items.value.filter(i => i.category === 'tent').reduce((s, i) => s + i.capacity * i.qty, 0));
const capacityShort = computed(() => items.value.length > 0 && tentCapacity.value < form.value.capacity);
const seasonWeak = computed(() =>
  items.value.some(i => i.category !== 'stove' && i.season_level < form.value.season_level));

const budgetYuan = computed({
  get: () => form.value.budget_limit_cents / 100,
  set: v => { form.value.budget_limit_cents = Math.round((v || 0) * 100); },
});

async function load() {
  loading.value = true;
  try {
    const [p, cat, vs, ev] = await Promise.all([
      api.getPlan(route.params.id),
      api.listEquipment(),
      api.listVersions(route.params.id),
      api.listEvents(route.params.id),
    ]);
    plan.value = p;
    items.value = p.items;
    form.value = {
      title: p.title, capacity: p.capacity, season_level: p.season_level,
      weight_limit_g: p.weight_limit_g, budget_limit_cents: p.budget_limit_cents,
    };
    catalog.value = cat;
    versions.value = vs;
    events.value = ev;
  } catch (e) {
    ElMessage.error(e.message);
    router.push('/plans');
  } finally {
    loading.value = false;
  }
}

function addItem(id) {
  if (!id) return;
  const eq = catalog.value.find(e => e.id === id);
  const exist = items.value.find(i => i.equipment_id === id);
  if (exist) exist.qty += 1;
  else if (eq) items.value.push({ ...eq, equipment_id: eq.id, qty: 1, note: '', item_status: 'ok', return_reason: '' });
  if (eq?.occupied_by?.length) {
    ElMessage.warning(`注意：「${eq.name}」正被 ${eq.occupied_by.map(o => o.code).join('、')} 占用`);
  }
  pickId.value = null;
}

function onQty(row, v) {
  // ItemsTable 传入的是带超限标记的行副本，需按 equipment_id 回写父级原始行，
  // 否则数量修改不会进入保存载荷与实时合计
  const target = items.value.find(i => i.equipment_id === row.equipment_id);
  if (target) target.qty = v;
  else row.qty = v;
}
function onRemove(row) {
  items.value = items.value.filter(i => i.equipment_id !== row.equipment_id);
}

async function save(submit) {
  saving.value = true;
  try {
    await api.updatePlan(plan.value.id, {
      actor: user.name,
      title: form.value.title,
      capacity: form.value.capacity,
      season_level: form.value.season_level,
      weight_limit_g: form.value.weight_limit_g,
      budget_limit_cents: form.value.budget_limit_cents,
      items: items.value.map(i => ({ equipment_id: i.equipment_id, qty: i.qty, note: i.note || '' })),
    });
    if (submit) {
      if (overWeight.value || overBudget.value) {
        await ElMessageBox.confirm(
          `当前整单${overWeight.value ? '重量超限' : ''}${overWeight.value && overBudget.value ? '且' : ''}${overBudget.value ? '预算超限' : ''}，仍要提交审核吗？`,
          '超限确认', { type: 'warning', confirmButtonText: '仍要提交', cancelButtonText: '再改改' },
        );
      }
      const p = await api.submitPlan(plan.value.id, user.name);
      ElMessage.success(`已提交审核（v${p.version}）`);
    } else {
      ElMessage.success('草稿已保存');
    }
    await load();
  } catch (e) {
    if (e !== 'cancel') ElMessage.error(e.message || e);
  } finally {
    saving.value = false;
  }
}

function actionLabel(a) {
  return { create: '创建', update: '编辑', submit: '提交审核', resubmit: '改版重提', approve: '整单通过', return: '退回' }[a] || a;
}

onMounted(load);
</script>
