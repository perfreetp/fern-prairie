<template>
  <div>
    <div class="panel flex gap-sm wrap">
      <h2 class="panel-title grow" style="margin:0">搭配单</h2>
      <el-radio-group v-model="statusFilter" size="small">
        <el-radio-button value="">全部</el-radio-button>
        <el-radio-button v-for="(s, k) in STATUS_MAP" :key="k" :value="k">{{ s.label }}</el-radio-button>
      </el-radio-group>
      <el-button type="primary" @click="createDialog = true">新建搭配单</el-button>
    </div>

    <div class="panel" v-loading="loading">
      <el-table :data="plans" style="width:100%" @row-click="r => $router.push(`/plans/${r.id}`)" row-class-name="clickable-row">
        <el-table-column prop="code" label="单号" width="140" />
        <el-table-column prop="title" label="标题" min-width="180" />
        <el-table-column prop="stylist" label="搭配师" width="90" />
        <el-table-column label="状态" width="100">
          <template #default="{ row }">
            <el-tag :type="STATUS_MAP[row.status].type" effect="dark" size="small">{{ STATUS_MAP[row.status].label }}</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="版本" width="70" align="center">
          <template #default="{ row }"><el-tag effect="plain" size="small">v{{ row.version }}</el-tag></template>
        </el-table-column>
        <el-table-column label="件数" width="70" align="center">
          <template #default="{ row }">{{ row.item_count }}</template>
        </el-table-column>
        <el-table-column label="重量 / 上限" min-width="150">
          <template #default="{ row }">
            <span class="mono" :class="{ 'text-danger': row.total_weight_g > row.weight_limit_g }">
              {{ fmtWeight(row.total_weight_g) }} / {{ fmtWeight(row.weight_limit_g) }}
            </span>
            <el-tag v-if="row.total_weight_g > row.weight_limit_g" class="flag-tag" size="small" type="danger">超重</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="预算 / 上限" min-width="170">
          <template #default="{ row }">
            <span class="mono" :class="{ 'text-danger': row.total_price_cents > row.budget_limit_cents }">
              {{ fmtPrice(row.total_price_cents) }} / {{ fmtPrice(row.budget_limit_cents) }}
            </span>
            <el-tag v-if="row.total_price_cents > row.budget_limit_cents" class="flag-tag" size="small" type="danger">超预算</el-tag>
          </template>
        </el-table-column>
        <el-table-column label="更新时间" width="160">
          <template #default="{ row }"><span class="muted">{{ fmtTime(row.updated_at) }}</span></template>
        </el-table-column>
      </el-table>
    </div>

    <el-dialog v-model="createDialog" title="新建搭配单" width="min(480px, 94vw)">
      <el-form label-width="96px">
        <el-form-item label="标题" required>
          <el-input v-model="newPlan.title" placeholder="如：周末双人三季轻徒步" />
        </el-form-item>
        <el-form-item label="适用人数">
          <el-input-number v-model="newPlan.capacity" :min="1" :max="20" />
        </el-form-item>
        <el-form-item label="季节档位">
          <el-select v-model="newPlan.season_level" style="width:100%">
            <el-option v-for="(l, v) in SEASON_MAP" :key="v" :value="Number(v)" :label="l" />
          </el-select>
        </el-form-item>
        <el-form-item label="重量上限">
          <el-input-number v-model="newPlan.weight_limit_g" :min="1000" :step="500" /> g
        </el-form-item>
        <el-form-item label="预算上限">
          <el-input-number v-model="budgetYuan" :min="0" :step="100" /> 元
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="createDialog = false">取消</el-button>
        <el-button type="primary" :loading="creating" @click="create">创建</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<script setup>
import { ref, computed, watch, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';
import { api } from '../api.js';
import { useUserStore } from '../stores/user.js';
import { STATUS_MAP, SEASON_MAP, fmtWeight, fmtPrice, fmtTime } from '../utils/format.js';

const router = useRouter();
const user = useUserStore();
const plans = ref([]);
const loading = ref(false);
const statusFilter = ref('');
const createDialog = ref(false);
const creating = ref(false);
const newPlan = ref({ title: '', capacity: 2, season_level: 3, weight_limit_g: 20000, budget_limit_cents: 600000 });

const budgetYuan = computed({
  get: () => newPlan.value.budget_limit_cents / 100,
  set: v => { newPlan.value.budget_limit_cents = Math.round((v || 0) * 100); },
});

async function load() {
  loading.value = true;
  try {
    plans.value = await api.listPlans(statusFilter.value || undefined);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    loading.value = false;
  }
}
watch(statusFilter, load);

async function create() {
  if (!newPlan.value.title.trim()) { ElMessage.warning('请填写标题'); return; }
  creating.value = true;
  try {
    const p = await api.createPlan({ ...newPlan.value, title: newPlan.value.title.trim(), stylist: user.name });
    createDialog.value = false;
    router.push(`/plans/${p.id}`);
  } catch (e) {
    ElMessage.error(e.message);
  } finally {
    creating.value = false;
  }
}

onMounted(load);
</script>

<style>
.clickable-row { cursor: pointer; }
</style>
