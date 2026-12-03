<template>
  <div>
    <div class="panel">
      <div class="flex gap-sm wrap">
        <h2 class="panel-title grow" style="margin:0">装备库</h2>
        <el-radio-group :model-value="ui.equipCategory" @change="v => setFilter(v, ui.equipKeyword)">
          <el-radio-button value="">全部</el-radio-button>
          <el-radio-button v-for="(c, k) in CATEGORY_MAP" :key="k" :value="k">{{ c.label }}</el-radio-button>
        </el-radio-group>
        <el-input
          :model-value="ui.equipKeyword"
          placeholder="搜索名称 / SKU / 品牌"
          clearable
          style="width: 220px"
          :prefix-icon="Search"
          @update:model-value="v => setFilter(ui.equipCategory, v)"
        />
      </div>
    </div>

    <div class="panel">
      <div v-loading="loading">
        <el-empty v-if="!list.length && !loading" description="没有匹配的装备" />
        <div class="equip-grid">
          <div v-for="e in list" :key="e.id" class="equip-card">
            <div class="equip-card-head">
              <el-checkbox
                :model-value="ui.equipChecked.includes(e.id)"
                @change="toggleCheck(e.id)"
                style="margin-right:2px"
              />
              <div class="equip-swatch" :style="{ background: e.color }">{{ CATEGORY_MAP[e.category].icon }}</div>
              <div class="grow">
                <div class="equip-name">{{ e.name }}</div>
                <div class="equip-meta">{{ e.sku }} · {{ e.brand }}</div>
              </div>
            </div>
            <div class="equip-tags">
              <el-tag size="small" effect="plain">{{ CATEGORY_MAP[e.category].label }}</el-tag>
              <el-tag size="small" effect="plain" type="info">{{ SEASON_MAP[e.season_level] }}</el-tag>
              <el-tag size="small" effect="plain" type="info">{{ e.capacity }} 人</el-tag>
              <el-tag v-if="e.stock <= 3" size="small" type="warning">库存 {{ e.stock }}</el-tag>
            </div>
            <div class="flex gap-sm mono">
              <span>{{ fmtWeight(e.weight_g) }}</span>
              <span class="muted">·</span>
              <span>{{ fmtPrice(e.price_cents) }}</span>
            </div>
            <!-- 占用提示 -->
            <el-popover v-if="e.occupied_by.length" placement="top" width="300" trigger="hover">
              <template #reference>
                <el-tag size="small" type="warning" effect="light" style="cursor:pointer">
                  ⚠ 被 {{ e.occupied_by.length }} 张单占用
                </el-tag>
              </template>
              <div class="occupancy-tip">
                <div v-for="o in e.occupied_by" :key="o.plan_id">
                  <router-link :to="`/plans/${o.plan_id}`">{{ o.code }}</router-link>
                  《{{ o.title }}》 ×{{ o.qty }}
                  <el-tag size="small" :type="STATUS_MAP[o.status].type" effect="plain">
                    {{ STATUS_MAP[o.status].label }}
                  </el-tag>
                  <span class="muted">（{{ o.stylist }}）</span>
                </div>
              </div>
            </el-popover>
          </div>
        </div>
      </div>
    </div>

    <!-- 底部操作条 -->
    <div class="panel flex gap-sm wrap" style="position:sticky;bottom:var(--space-sm)">
      <span>已勾选 <b>{{ ui.equipChecked.length }}</b> 件装备</span>
      <span class="grow" />
      <el-button @click="ui.setEquipChecked([])" :disabled="!ui.equipChecked.length">清空勾选</el-button>
      <el-button type="primary" :disabled="!ui.equipChecked.length" @click="openAddDialog">加入搭配单</el-button>
    </div>

    <!-- 加入搭配单对话框 -->
    <el-dialog v-model="addDialog" title="加入搭配单" width="min(480px, 94vw)">
      <el-radio-group v-model="addMode" class="mb-sm">
        <el-radio-button value="existing">加入已有单</el-radio-button>
        <el-radio-button value="new">新建搭配单</el-radio-button>
      </el-radio-group>
      <template v-if="addMode === 'existing'">
        <el-select v-model="targetPlanId" placeholder="选择草稿 / 已退回的搭配单" style="width:100%">
          <el-option v-for="p in editablePlans" :key="p.id" :value="p.id"
                     :label="`${p.code} 《${p.title}》（${STATUS_MAP[p.status].label}）`" />
        </el-select>
      </template>
      <template v-else>
        <el-input v-model="newTitle" placeholder="搭配单标题，如：周末双人三季轻徒步" class="mb-sm" />
      </template>
      <template #footer>
        <el-button @click="addDialog = false">取消</el-button>
        <el-button type="primary" :loading="adding" @click="confirmAdd">确定</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { Search } from '@element-plus/icons-vue';
import { api } from '../api.js';
import { useUiStore } from '../stores/ui.js';
import { useUserStore } from '../stores/user.js';
import { CATEGORY_MAP, SEASON_MAP, STATUS_MAP, fmtWeight, fmtPrice } from '../utils/format.js';

const ui = useUiStore();
const user = useUserStore();
const router = useRouter();

const list = ref([]);
const loading = ref(false);
const addDialog = ref(false);
const addMode = ref('existing');
const targetPlanId = ref(null);
const newTitle = ref('');
const adding = ref(false);
const editablePlans = ref([]);

async function load() {
  loading.value = true;
  try {
    list.value = await api.listEquipment({ category: ui.equipCategory, q: ui.equipKeyword });
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}

let filterTimer;
function setFilter(category, keyword) {
  ui.setEquipFilter(category, keyword);
  clearTimeout(filterTimer);
  filterTimer = setTimeout(load, 250);
}

function toggleCheck(id) {
  const set = new Set(ui.equipChecked);
  set.has(id) ? set.delete(id) : set.add(id);
  ui.setEquipChecked([...set]);
}

async function openAddDialog() {
  const plans = await api.listPlans();
  editablePlans.value = plans.filter(p => ['draft', 'returned'].includes(p.status));
  addMode.value = editablePlans.value.length ? 'existing' : 'new';
  targetPlanId.value = editablePlans.value[0]?.id ?? null;
  newTitle.value = '';
  addDialog.value = true;
}

async function confirmAdd() {
  adding.value = true;
  try {
    let planId = targetPlanId.value;
    if (addMode.value === 'new') {
      if (!newTitle.value.trim()) { ElMessage.warning('请填写搭配单标题'); adding.value = false; return; }
      const p = await api.createPlan({ title: newTitle.value.trim(), stylist: user.name });
      planId = p.id;
    }
    const plan = await api.getPlan(planId);
    const merged = new Map(plan.items.map(i => [i.equipment_id, { equipment_id: i.equipment_id, qty: i.qty, note: i.note }]));
    for (const id of ui.equipChecked) {
      if (merged.has(id)) merged.get(id).qty += 1;
      else merged.set(id, { equipment_id: id, qty: 1, note: '' });
    }
    await api.updatePlan(planId, { actor: user.name, items: [...merged.values()] });
    ElMessage.success('已加入搭配单');
    ui.setEquipChecked([]);
    addDialog.value = false;
    router.push(`/plans/${planId}`);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    adding.value = false;
  }
}

onMounted(load);
</script>
