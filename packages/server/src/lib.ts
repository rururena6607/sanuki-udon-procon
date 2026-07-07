/**
 * ライブラリ用バレル。HTTP サーバー本体(index.ts)を起動せずに、
 * 試合セッション・ボット・エラー型を他パッケージ（Next.js アプリ等）から再利用するための入口。
 */
export {
  MatchSession,
  MatchStore,
  SubmissionError,
  RequestError,
  type TeamSpec,
  type MatchReplay,
} from './store.js';
export {
  makeBotContext,
  planDay,
  defaultAssignments,
  type BotContext,
} from './bot.js';
