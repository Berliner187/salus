from dataclasses import dataclass, field

@dataclass(frozen=True)
class MetricDef:
    slug: str
    hk_types: tuple
    title_ru: str
    title_en: str
    unit: str
    system: str
    agg: str  # sum | avg | last
    precision: int = 1
    note: str = ""

_pct = {
    "oxygenSaturation", "bodyFatPercentage", "walkingAsymmetry", "doubleSupport", "walkingSteadiness",
}

_CATALOG = [
    # Cardiovascular
    MetricDef("heartRate", ("HKQuantityTypeIdentifierHeartRate",), "Частота сердечных сокращений", "Heart Rate", "bpm", "cardio", "avg", 0),
    MetricDef("restingHeartRate", ("HKQuantityTypeIdentifierRestingHeartRate",), "Пульс в покое", "Resting Heart Rate", "bpm", "cardio", "avg", 0),
    MetricDef("walkingHeartRateAverage", ("HKQuantityTypeIdentifierWalkingHeartRateAverage",), "Средний пульс при ходьбе", "Walking Heart Rate", "bpm", "cardio", "avg", 0),
    MetricDef("heartRateRecovery", ("HKQuantityTypeIdentifierHeartRateRecoveryOneMinute",), "Восстановление ЧСС", "Heart Rate Recovery", "bpm", "cardio", "avg", 0),
    MetricDef("hrv", ("HKQuantityTypeIdentifierHeartRateVariabilitySDNN",), "Вариабельность ритма SDNN", "Heart Rate Variability (SDNN)", "ms", "cardio", "avg", 1),
    MetricDef("vo2Max", ("HKQuantityTypeIdentifierVO2Max",), "Кардиовыносливость VO₂max", "VO₂ Max", "ml/kg/min", "cardio", "last", 1),
    MetricDef("bloodPressureSystolic", ("HKQuantityTypeIdentifierBloodPressureSystolic",), "Систолическое АД", "Systolic Blood Pressure", "mmHg", "cardio", "avg", 0),
    MetricDef("bloodPressureDiastolic", ("HKQuantityTypeIdentifierBloodPressureDiastolic",), "Диастолическое АД", "Diastolic Blood Pressure", "mmHg", "cardio", "avg", 0),
    MetricDef("bloodGlucose", ("HKQuantityTypeIdentifierBloodGlucose",), "Глюкоза", "Blood Glucose", "mg/dL", "cardio", "avg", 0),
    # Respiratory
    MetricDef("respiratoryRate", ("HKQuantityTypeIdentifierRespiratoryRate",), "Частота дыхания", "Respiratory Rate", "br/min", "respiratory", "avg", 1),
    MetricDef("oxygenSaturation", ("HKQuantityTypeIdentifierOxygenSaturation",), "Насыщение крови кислородом SpO₂", "Oxygen Saturation", "%", "respiratory", "avg", 1),
    # Activity
    MetricDef("steps", ("HKQuantityTypeIdentifierStepCount",), "Шаги", "Steps", "count", "activity", "sum", 0),
    MetricDef("distanceWalkingRunning", ("HKQuantityTypeIdentifierDistanceWalkingRunning",), "Дистанция ходьбы и бега", "Walking & Running Distance", "km", "activity", "sum", 2),
    MetricDef("distanceCycling", ("HKQuantityTypeIdentifierDistanceCycling",), "Дистанция велосипеда", "Cycling Distance", "km", "activity", "sum", 2),
    MetricDef("distanceSwimming", ("HKQuantityTypeIdentifierDistanceSwimming",), "Дистанция плавания", "Swimming Distance", "km", "activity", "sum", 2),
    MetricDef("activeEnergy", ("HKQuantityTypeIdentifierActiveEnergyBurned",), "Активная энергия", "Active Energy", "kcal", "activity", "sum", 0),
    MetricDef("basalEnergy", ("HKQuantityTypeIdentifierBasalEnergyBurned",), "Энергия покоя", "Basal Energy", "kcal", "activity", "sum", 0),
    MetricDef("exerciseTime", ("HKQuantityTypeIdentifierAppleExerciseTime",), "Минуты упражнений", "Exercise Minutes", "min", "activity", "sum", 0),
    MetricDef("standTime", ("HKQuantityTypeIdentifierAppleStandTime",), "Время стояния", "Stand Time", "min", "activity", "sum", 0),
    MetricDef("standHours", ("HKCategoryTypeIdentifierAppleStandHour",), "Часы стояния", "Apple Stand Hours", "h", "activity", "sum", 0),
    MetricDef("flightsClimbed", ("HKQuantityTypeIdentifierFlightsClimbed",), "Пройденные этажи", "Flights Climbed", "count", "activity", "sum", 0),
    # Body
    MetricDef("bodyMass", ("HKQuantityTypeIdentifierBodyMass",), "Масса тела", "Body Mass", "kg", "body", "last", 1),
    MetricDef("height", ("HKQuantityTypeIdentifierHeight",), "Рост", "Height", "cm", "body", "last", 1),
    MetricDef("bodyFatPercentage", ("HKQuantityTypeIdentifierBodyFatPercentage",), "Процент жировой ткани", "Body Fat Percentage", "%", "body", "last", 1),
    MetricDef("leanBodyMass", ("HKQuantityTypeIdentifierLeanBodyMass",), "Безжировая масса", "Lean Body Mass", "kg", "body", "last", 1),
    MetricDef("waistCircumference", ("HKQuantityTypeIdentifierWaistCircumference",), "Окружность талии", "Waist Circumference", "cm", "body", "last", 0),
    MetricDef("bodyTemperature", ("HKQuantityTypeIdentifierBodyTemperature",), "Температура тела", "Body Temperature", "°C", "body", "avg", 1),
    MetricDef("wristTemperature", ("HKQuantityTypeIdentifierAppleSleepingWristTemperature",), "Температура запястья", "Wrist Temperature", "°C", "body", "avg", 1),
    # Mobility
    MetricDef("walkingSpeed", ("HKQuantityTypeIdentifierWalkingSpeed",), "Скорость ходьбы", "Walking Speed", "km/h", "mobility", "last", 1),
    MetricDef("walkingStepLength", ("HKQuantityTypeIdentifierWalkingStepLength",), "Длина шага", "Walking Step Length", "cm", "mobility", "last", 1),
    MetricDef("walkingAsymmetry", ("HKQuantityTypeIdentifierWalkingAsymmetryPercentage",), "Асимметрия ходьбы", "Walking Asymmetry", "%", "mobility", "avg", 1),
    MetricDef("doubleSupport", ("HKQuantityTypeIdentifierWalkingDoubleSupportPercentage",), "Время двойной опоры", "Double Support", "%", "mobility", "avg", 1),
    MetricDef("walkingSteadiness", ("HKQuantityTypeIdentifierAppleWalkingSteadiness",), "Устойчивость при ходьбе", "Walking Steadiness", "%", "mobility", "avg", 1),
    MetricDef("stairAscentSpeed", ("HKQuantityTypeIdentifierStairAscentSpeed",), "Скорость подъёма по лестнице", "Stair Ascent Speed", "m/s", "mobility", "avg", 2),
    MetricDef("stairDescentSpeed", ("HKQuantityTypeIdentifierStairDescentSpeed",), "Скорость спуска по лестнице", "Stair Descent Speed", "m/s", "mobility", "avg", 2),
    MetricDef("sixMinuteWalk", ("HKQuantityTypeIdentifierSixMinuteWalkTestDistance",), "Дистанция шестиминутной ходьбы", "Six-Minute Walk Test", "m", "mobility", "last", 0),
    # Environment
    MetricDef("environmentalAudio", ("HKQuantityTypeIdentifierEnvironmentalAudioExposure",), "Уровень окружающего шума", "Environmental Noise", "dB", "environment", "avg", 0),
    MetricDef("headphoneAudio", ("HKQuantityTypeIdentifierHeadphoneAudioExposure",), "Воздействие звука через наушники", "Headphone Audio Exposure", "dB", "environment", "avg", 0),
    MetricDef("timeInDaylight", ("HKQuantityTypeIdentifierTimeInDaylight",), "Время при дневном свете", "Time in Daylight", "min", "environment", "sum", 0),
    # Optional / dietary
    MetricDef("mindfulMinutes", ("HKCategoryTypeIdentifierMindfulSession",), "Осознанность и медитация", "Mindfulness Sessions", "min", "optional", "sum", 0),
    MetricDef("dietaryWater", ("HKQuantityTypeIdentifierDietaryWater",), "Вода", "Water", "L", "optional", "sum", 1),
    MetricDef("dietaryCaffeine", ("HKQuantityTypeIdentifierDietaryCaffeine",), "Кофеин", "Caffeine", "mg", "optional", "sum", 0),
    MetricDef("dietaryEnergy", ("HKQuantityTypeIdentifierDietaryEnergyConsumed",), "Питание (энергия)", "Dietary Energy", "kcal", "optional", "sum", 0),
    MetricDef("dietaryProtein", ("HKQuantityTypeIdentifierDietaryProtein",), "Белок", "Protein", "g", "optional", "sum", 0),
    MetricDef("dietaryCarbohydrates", ("HKQuantityTypeIdentifierDietaryCarbohydrates",), "Углеводы", "Carbohydrates", "g", "optional", "sum", 0),
    MetricDef("dietaryFatTotal", ("HKQuantityTypeIdentifierDietaryFatTotal",), "Жиры", "Total Fat", "g", "optional", "sum", 0),
]

BY_SLUG = {m.slug: m for m in _CATALOG}
BY_HK = {}
for m in _CATALOG:
    for hk in m.hk_types:
        BY_HK[hk] = m

SYSTEM_RU = {
    "cardio": "Сердечно-сосудистая система",
    "respiratory": "Дыхательная система",
    "activity": "Активность",
    "body": "Параметры тела",
    "mobility": "Мобильность",
    "environment": "Окружающая среда",
    "optional": "Дополнительно",
}

_PCT = _pct


def _convert(slug, value, unit):
    if value is None:
        return None
    u = (unit or "").lower()
    if slug in _PCT and value <= 1.0:
        return value * 100.0
    if slug == "bodyMass":
        if u.startswith("lb") or u == "pound":
            return value * 0.45359237
        if u == "g":
            return value / 1000.0
        if u == "oz":
            return value * 0.0283495
    if slug == "leanBodyMass":
        if u.startswith("lb") or u == "pound":
            return value * 0.45359237
        if u == "g":
            return value / 1000.0
    if slug == "height":
        if u == "m":
            return value * 100.0
        if u == "in" or u == "inch":
            return value * 2.54
        if u == "ft" or u == "foot":
            return value * 30.48
    if slug == "waistCircumference":
        if u == "m":
            return value * 100.0
        if u == "in" or u == "inch":
            return value * 2.54
    if slug in ("distanceWalkingRunning", "distanceCycling", "distanceSwimming"):
        if u == "m":
            return value / 1000.0
        if u in ("mi", "mile"):
            return value * 1.609344
        if u == "yd":
            return value * 0.0009144
    if slug in ("activeEnergy", "basalEnergy", "dietaryEnergy"):
        if u == "kj":
            return value / 4.184
        if u == "cal":
            return value / 1000.0
    if slug == "dietaryWater":
        if u in ("ml", "milliliter"):
            return value / 1000.0
        if u in ("fl_oz_us", "fl_oz"):
            return value * 0.0295735
    if slug == "dietaryCaffeine":
        if u == "g":
            return value * 1000.0
    if slug in ("dietaryProtein", "dietaryCarbohydrates", "dietaryFatTotal"):
        if u == "mg":
            return value / 1000.0
    if slug in ("walkingSpeed", "stairAscentSpeed", "stairDescentSpeed"):
        if u == "m/s":
            return value * 3.6 if slug == "walkingSpeed" else value
        if u in ("mi/h", "mph"):
            return value * 1.609344
        if u == "km/h":
            return value
    if slug == "sixMinuteWalk":
        if u == "ft" or u == "foot":
            return value * 0.3048
        if u == "yd":
            return value * 0.9144
    if slug == "walkingStepLength":
        if u == "m":
            return value * 100.0
        if u == "in":
            return value * 2.54
    if "temperature" in slug:
        if u == "degf" or u == "°f":
            return (value - 32) * 5.0 / 9.0
    if slug == "bloodGlucose":
        if u == "mmol/l":
            return value * 18.0182
    return value


def convert_value(slug, value, unit):
    return _convert(slug, value, unit)


def normalize_hk_type(hk_type):
    return BY_HK.get(hk_type)


def is_hk_known(hk_type):
    return hk_type in BY_HK


def unit_of(slug):
    m = BY_SLUG.get(slug)
    return m.unit if m else "count"


def precision_of(slug):
    m = BY_SLUG.get(slug)
    return m.precision if m else 1
