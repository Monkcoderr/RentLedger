export function dueDayFromMoveInDate(moveInDate: string): number {
  const day = Number(moveInDate.slice(8, 10))
  return Number.isInteger(day) && day >= 1 && day <= 31 ? day : 1
}

export function ordinalDay(day: number): string {
  const mod100 = day % 100
  if (mod100 >= 11 && mod100 <= 13) return `${day}th`
  if (day % 10 === 1) return `${day}st`
  if (day % 10 === 2) return `${day}nd`
  if (day % 10 === 3) return `${day}rd`
  return `${day}th`
}

export function monthlyDueLabel(moveInDate: string): string {
  return `Due ${ordinalDay(dueDayFromMoveInDate(moveInDate))} monthly`
}
