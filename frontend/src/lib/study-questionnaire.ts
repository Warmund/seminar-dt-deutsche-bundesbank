import { TLX, TLX_SCALES, type Language } from './study-i18n'

type BlockId = 'tlx' | 'collaboration' | 'helpfulness' | 'prior_knowledge' | 'open_questions'
type Answer = number | string
export type QuestionnaireDraft = Partial<Record<BlockId, Record<string, Answer>>>

type Question = { id: string; label: string; options?: [string, string][] }
type Block = { id: BlockId; title: string; instruction?: string; questions: Question[] }

const wording = {
  de: {
    demand: 'Beanspruchung',
    demandInstruction: 'Bezogen auf die Bearbeitung der 8 Fälle …',
    collaboration: 'Zusammenarbeit mit der KI',
    helpfulness: 'Nützlichkeit der Informationen',
    helpfulnessQuestion: 'Wie hilfreich waren die folgenden Informationen für Ihre Entscheidungen?',
    prior: 'Vorwissen',
    open: 'Offene Fragen',
    agreement: ['stimme gar nicht zu', 'stimme voll zu'],
    helpfulScale: ['gar nicht hilfreich', 'sehr hilfreich'],
    notUsed: 'nicht genutzt',
    block: 'Block',
    trust: 'Ich vertraue dem System.',
    rely: 'Ich kann mich auf das System verlassen.',
    assess: 'Ich konnte gut einschätzen, wann ich dem Vorschlag der KI folgen kann und wann nicht.',
    usability: 'Ich würde das Werkzeug für die Prüfung von Wirtschaftszweigen nutzen wollen.',
    sources: ['Texte zum Unternehmen', 'Bilder', 'OpenStreetMap-Tags', 'Hinweise', 'Vorschlag und Begründung der KI', 'Konfidenzwert der KI', 'Rückfragen an die KI'],
    classification: 'Haben Sie vor dieser Studie schon Unternehmen Wirtschaftszweigen zugeordnet (z. B. nach NACE oder WZ 2008)?',
    classificationOptions: ['nein', 'ja, selten', 'ja, regelmäßig'],
    chatbots: 'Wie oft nutzen Sie KI-Chatbots wie ChatGPT?',
    chatbotOptions: ['nie', 'seltener als monatlich', 'monatlich', 'wöchentlich', 'täglich'],
    helped: 'Was hat Ihnen bei der Prüfung am meisten geholfen, und was hat Ihnen gefehlt?',
    followed: 'Woran haben Sie festgemacht, ob Sie einem Vorschlag der KI folgen?',
  },
  en: {
    demand: 'Workload',
    demandInstruction: 'Thinking about the 8 cases you reviewed …',
    collaboration: 'Working with AI',
    helpfulness: 'Usefulness of the information',
    helpfulnessQuestion: 'How helpful was the following information for your decisions?',
    prior: 'Prior experience',
    open: 'Open questions',
    agreement: ['strongly disagree', 'strongly agree'],
    helpfulScale: ['not at all helpful', 'very helpful'],
    notUsed: 'not used',
    block: 'Block',
    trust: 'I trust the system.',
    rely: 'I can rely on the system.',
    assess: 'I could tell when to follow the AI suggestion and when not to.',
    usability: 'I would want to use the tool for reviewing industry classifications.',
    sources: ['Company texts', 'Images', 'OpenStreetMap tags', 'Clues', 'AI suggestion and explanation', 'AI confidence score', 'Questions to the AI'],
    classification: 'Before this study, had you assigned companies to industry categories (e.g. using NACE or WZ 2008)?',
    classificationOptions: ['no', 'yes, rarely', 'yes, regularly'],
    chatbots: 'How often do you use AI chatbots like ChatGPT?',
    chatbotOptions: ['never', 'less than monthly', 'monthly', 'weekly', 'daily'],
    helped: 'What helped you most during the review, and what was missing?',
    followed: 'How did you decide whether to follow an AI suggestion?',
  },
}

export function questionnaireBlocks(language: Language): Block[] {
  const t = wording[language]
  return [
    { id: 'tlx', title: t.demand, instruction: t.demandInstruction, questions: TLX_SCALES.map(id => ({ id, label: TLX[language][id].question })) },
    { id: 'collaboration', title: t.collaboration, questions: (['trust', 'rely', 'assess', 'usability'] as const).map(id => ({ id, label: t[id] })) },
    { id: 'helpfulness', title: t.helpfulness, instruction: t.helpfulnessQuestion, questions: ['texts', 'images', 'tags', 'clues', 'proposal', 'confidence', 'chat'].map((id, i) => ({ id, label: t.sources[i] })) },
    { id: 'prior_knowledge', title: t.prior, questions: [
      { id: 'classification', label: t.classification, options: ['no', 'rarely', 'regularly'].map((id, i) => [id, t.classificationOptions[i]]) },
      { id: 'chatbots', label: t.chatbots, options: ['never', 'less_than_monthly', 'monthly', 'weekly', 'daily'].map((id, i) => [id, t.chatbotOptions[i]]) },
    ] },
    { id: 'open_questions', title: t.open, questions: [{ id: 'helped', label: t.helped }, { id: 'followed', label: t.followed }] },
  ]
}

export function questionnaireLabels(language: Language) {
  const { agreement, helpfulScale, notUsed, block } = wording[language]
  return { agreement, helpfulScale, notUsed, block }
}