<template>
  <el-container class="app-shell">
    <el-header class="topbar">
      <div class="brand">
        <RouterLink to="/matches" class="brand-link">Player Journey Replay</RouterLink>
        <span>Player Journey Visualization</span>
      </div>
      <div class="top-metrics">
        <RouterLink to="/matches" class="top-link">Matches</RouterLink>
      </div>
    </el-header>

    <RouterView />
  </el-container>
</template>
