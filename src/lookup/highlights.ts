import { sameName } from './records';

export const shared = (mine: string[], theirs: string[]) => theirs.filter((t) => mine.some((m) => sameName(m, t)));
