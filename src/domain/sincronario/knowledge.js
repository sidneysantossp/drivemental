(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    const { AreaKnowledge } = require("./area-knowledge.js");
    module.exports = factory(AreaKnowledge);
    return;
  }

  root.DriveAstralKnowledge = factory(root.DriveAstralAreaKnowledge).SincronarioKnowledge;
})(typeof globalThis !== "undefined" ? globalThis : this, function (AreaKnowledge) {
  const KNOWLEDGE_VERSION = "0.9.0";

  function normalizeFocusArea(value) {
    const normalized = AreaKnowledge.normalizeAreaId(value);
    return {
      key: normalized.areaId,
      id: normalized.areaId,
      label: normalized.content.title,
      title: normalized.content.title,
      intent: normalized.content.intent,
      contentFallbackUsed: normalized.contentFallbackUsed,
    };
  }

  function buildKnowledgeMeta() {
    return {
      name: "drive-astral-sincronario-knowledge-base",
      version: KNOWLEDGE_VERSION,
      content_version: AreaKnowledge.contentVersion,
      status: "implemented_area_interpretation",
      rules_applied: [
        "area-coordinate-application-v0.3",
        "snapshot-preserved-interpretation-v0.1",
      ],
      sources: [
        {
          id: AreaKnowledge.contentVersion,
          label: "Base interpretativa editorial por area, sem IA em tempo de execucao",
          status: "editorial_versionada",
        },
      ],
    };
  }

  function emptyGuidance(status, focusArea) {
    return {
      classification: "base_conhecimento",
      status,
      rule_id: null,
      focus_area: focusArea,
      interpretation: null,
      safety_note:
        "Conteudo simbolico e reflexivo. Nao e previsao nem substitui orientacao profissional medica, financeira, juridica ou psicologica.",
    };
  }

  function buildGuidance(reading, focusArea) {
    const personalMap = reading && reading.personal_map;
    const daily = reading && reading.daily;

    if (!personalMap || !personalMap.kin || !personalMap.kin.value) {
      return emptyGuidance(
        personalMap && personalMap.kin ? personalMap.kin.status : "invalido",
        focusArea,
      );
    }

    const interpretation = AreaKnowledge.buildInterpretation(reading, focusArea.id);
    const isSpecialDay = Boolean(
      daily
      && daily.kin_of_day
      && daily.kin_of_day.status === "fora_da_contagem"
    );

    return {
      classification: "base_conhecimento",
      status: isSpecialDay ? "derivado_dia_especial" : "derivado",
      rule_id: isSpecialDay ? "personal-map-special-day-v0.1" : "area-coordinate-application-v0.3",
      focus_area: focusArea,
      interpretation: {
        ...interpretation,
        specialDay: isSpecialDay,
        specialDayNote: isSpecialDay
          ? "Hoje e 0.0 Hunab Ku no metodo adotado. A orientacao usa seu mapa pessoal e a area escolhida, sem atribuir um Kin ao dia."
          : "",
        contentFallbackUsed: focusArea.contentFallbackUsed,
      },
      safety_note:
        "Conteudo simbolico e reflexivo. Nao e previsao nem substitui orientacao profissional medica, financeira, juridica ou psicologica.",
    };
  }

  function enrichReading(reading, options) {
    const focusArea = normalizeFocusArea(options && options.focusArea);

    if (!reading || typeof reading !== "object") {
      return {
        knowledge_base: buildKnowledgeMeta(),
        guidance: emptyGuidance("invalido", focusArea),
      };
    }

    return {
      ...reading,
      input: {
        ...(reading.input || {}),
        focus_area: {
          value: focusArea.id,
          label: focusArea.title,
          source: "informado_pelo_usuario",
          status: "valido",
          content_fallback_used: focusArea.contentFallbackUsed,
        },
      },
      knowledge_base: buildKnowledgeMeta(),
      guidance: buildGuidance(reading, focusArea),
    };
  }

  return {
    SincronarioKnowledge: {
      enrichReading,
      normalizeFocusArea,
      constants: {
        KNOWLEDGE_VERSION,
        AREA_CONTENT_VERSION: AreaKnowledge.contentVersion,
        AREA_KNOWLEDGE: AreaKnowledge.areaKnowledge,
      },
    },
  };
});
