import { createRouter, createWebHashHistory } from 'vue-router';
import MatchSelectionPage from '../pages/MatchSelectionPage.vue';
import MatchDetailPage from '../pages/MatchDetailPage.vue';
import EventHeatmapPage from '../pages/EventHeatmapPage.vue';
import PlayerStatsPage from '../pages/PlayerStatsPage.vue';

export const router = createRouter({
  history: createWebHashHistory(import.meta.env.BASE_URL),
  routes: [
    {
      path: '/',
      redirect: '/matches',
    },
    {
      path: '/matches',
      name: 'matches',
      component: MatchSelectionPage,
    },
    {
      path: '/matches/:matchId',
      name: 'match-detail',
      component: MatchDetailPage,
    },
    {
      path: '/heatmap',
      name: 'event-heatmap',
      component: EventHeatmapPage,
    },
    {
      path: '/player-stats',
      name: 'player-stats',
      component: PlayerStatsPage,
    },
    {
      path: '/:pathMatch(.*)*',
      redirect: '/matches',
    },
  ],
});
