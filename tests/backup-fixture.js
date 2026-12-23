import {blankData} from '../site/src/core.js';
export const fixtureId=n=>`a0000000-0000-0000-0000-${String(n).padStart(12,'0')}`;
export function backupFixture(){
  const data=blankData();
  data.goals=[{id:fixtureId(1),title:'복원 목표',category:'자기계발',description:'테스트용',start_date:'2026-12-01',target_date:'2027-01-01',progress_mode:'tasks',progress:10}];
  data.tasks=[{id:fixtureId(2),title:'복원 할 일',due_date:'2026-12-23',priority:'A',priority_order:2,status:'done',goal_id:fixtureId(1),notes:'연결 유지'}];
  data.events=[{id:fixtureId(3),title:'복원 일정',event_date:'2026-12-23',event_time:'14:30:00',category:'개인',notes:'메모'}];
  data.diary_entries=[{id:fixtureId(4),entry_date:'2026-12-23',title:'복원 일기',body:'<script>기록은 텍스트</script>',gratitude:'감사',tomorrow:'내일',mood:'happy'}];
  data.habits=[{id:fixtureId(5),title:'복원 습관',start_date:'2026-12-01',active:true}];
  data.habit_logs=[{id:fixtureId(6),habit_id:fixtureId(5),log_date:'2026-12-23'}];
  return {format:'my-life-planner/v1',exported_at:'2026-12-23T00:00:00.000Z',data};
}
