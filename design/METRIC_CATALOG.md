# SALUS — Metric Catalog

Показатели отображаются только при наличии данных в активном импортированном архиве. Наличие любого типа зависит от модели часов, версии iOS/watchOS, региона и разрешений. Каждый тип хранится в канонических единицах; исходные значение и единица сохраняются в сырой таблице.

Обозначения агрегации: `sum` — сумма за интервал, `avg` — среднее, `last` — последнее значение интервала, `range` — min/avg/max за интервал, `event` — категориальные события.

## 1. Сердечно-сосудистая система
| slug | HK-тип | Название | Ед. | Агрегация | Визуализация |
|---|---|---|---|---|---|
| heartRate | HKQuantityTypeIdentifierHeartRate | Частота сердечных сокращений | bpm | range | Time series + range band |
| restingHeartRate | HKQuantityTypeIdentifierRestingHeartRate | Пульс в покое | bpm | avg | Trend + baseline |
| walkingHeartRateAverage | HKQuantityTypeIdentifierWalkingHeartRateAverage | Средний пульс при ходьбе | bpm | avg | Trend |
| heartRateRecovery | HKQuantityTypeIdentifierHeartRateRecoveryOneMinute | Восстановление ЧСС | bpm | avg | Decay/trend |
| hrv | HKQuantityTypeIdentifierHeartRateVariabilitySDNN | Вариабельность ритма SDNN | ms | avg | Distribution + trend |
| vo2Max | HKQuantityTypeIdentifierVO2Max | Кардиовыносливость VO₂max | ml/kg/min | last | Longitudinal trend |
| bloodPressureSystolic | HKQuantityTypeIdentifierBloodPressureSystolic | Систолическое АД | mmHg | avg | Dual range chart |
| bloodPressureDiastolic | HKQuantityTypeIdentifierBloodPressureDiastolic | Диастолическое АД | mmHg | avg | Dual range chart |
| bloodGlucose | HKQuantityTypeIdentifierBloodGlucose | Глюкоза | mg/dL | avg | Time series |
| heartRateZones | расчёт по heartRate | Пульсовые зоны | min / % | sum | Stacked bars |

## 2. Сон
| slug | Источник | Название | Визуализация |
|---|---|---|---|
| sleep | HKCategoryTypeIdentifierSleepAnalysis | Ночной сон, стадии, эффективность | Hypnogram, stacked bars, calendar |
| sleepHeartRate | heartRate в окне сна | Пульс во сне | Synchronized timeline |
| sleepHrv | hrv в окне сна | HRV во сне | Distribution |
| sleepRespiratoryRate | respiratoryRate в окне сна | Частота дыхания во сне | Range chart |
| sleepWristTemperature | HKQuantityTypeIdentifierAppleSleepingWristTemperature | Температура запястья | Baseline deviation |
| sleepOxygenSaturation | oxygenSaturation в окне сна | SpO₂ во сне | Range chart |

## 3. Дыхательная система
| slug | HK-тип | Название | Ед. | Агрегация |
|---|---|---|---|---|
| respiratoryRate | HKQuantityTypeIdentifierRespiratoryRate | Частота дыхания | br/min | avg |
| oxygenSaturation | HKQuantityTypeIdentifierOxygenSaturation | Насыщение крови кислородом SpO₂ | % | avg |

## 4. Активность
| slug | HK-тип | Название | Ед. | Агрегация |
|---|---|---|---|---|
| steps | HKQuantityTypeIdentifierStepCount | Шаги | count | sum |
| distanceWalkingRunning | HKQuantityTypeIdentifierDistanceWalkingRunning | Дистанция ходьбы и бега | km | sum |
| distanceCycling | HKQuantityTypeIdentifierDistanceCycling | Дистанция велосипеда | km | sum |
| distanceSwimming | HKQuantityTypeIdentifierDistanceSwimming | Дистанция плавания | km | sum |
| activeEnergy | HKQuantityTypeIdentifierActiveEnergyBurned | Активная энергия | kcal | sum |
| basalEnergy | HKQuantityTypeIdentifierBasalEnergyBurned | Энергия покоя | kcal | sum |
| exerciseTime | HKQuantityTypeIdentifierAppleExerciseTime | Минуты упражнений | min | sum |
| standTime | HKQuantityTypeIdentifierAppleStandTime | Время стояния | min | sum |
| standHours | HKCategoryTypeIdentifierAppleStandHour | Часы стояния | h | sum (stood) |
| flightsClimbed | HKQuantityTypeIdentifierFlightsClimbed | Пройденные этажи | count | sum |
| activityRings | ActivitySummary | Цели: энергия, упражнения, стояние | — | event |

## 5. Тренировки
`Workout` + `WorkoutStatistics` + `WorkoutRoute` (GPX): тип, длительность, дистанция, активная энергия, средний/максимальный пульс, темп, маршрут, набор высоты по GPX, серии пульса (из `WorkoutStatistics` и сырых записей в окне тренировки), время в пульсовых зонах (при заданных порогах). Дополнительные поля (каденс, мощность, SWOLF, плавание по гребкам) — только если присутствуют в `WorkoutStatistics`; иначе не показываются.

## 6. Тело
| slug | HK-тип | Название | Ед. | Агрегация |
|---|---|---|---|---|
| bodyMass | HKQuantityTypeIdentifierBodyMass | Масса тела | kg | last |
| height | HKQuantityTypeIdentifierHeight | Рост | cm | last |
| bmi | расчёт (bodyMass + height) | BMI | kg/m² | last |
| bodyFatPercentage | HKQuantityTypeIdentifierBodyFatPercentage | Процент жировой ткани | % | last |
| leanBodyMass | HKQuantityTypeIdentifierLeanBodyMass | Безжировая масса | kg | last |
| waistCircumference | HKQuantityTypeIdentifierWaistCircumference | Окружность талии | cm | last |
| bodyTemperature | HKQuantityTypeIdentifierBodyTemperature | Температура тела | °C | avg |
| wristTemperature | HKQuantityTypeIdentifierAppleSleepingWristTemperature | Температура запястья | °C | avg |

## 7. Мобильность
| slug | HK-тип | Название | Ед. |
|---|---|---|---|
| walkingSpeed | HKQuantityTypeIdentifierWalkingSpeed | Скорость ходьбы | km/h |
| walkingStepLength | HKQuantityTypeIdentifierWalkingStepLength | Длина шага | cm |
| walkingAsymmetry | HKQuantityTypeIdentifierWalkingAsymmetryPercentage | Асимметрия ходьбы | % |
| doubleSupport | HKQuantityTypeIdentifierWalkingDoubleSupportPercentage | Время двойной опоры | % |
| walkingSteadiness | HKQuantityTypeIdentifierAppleWalkingSteadiness | Устойчивость при ходьбе | % |
| stairAscentSpeed | HKQuantityTypeIdentifierStairAscentSpeed | Скорость подъёма по лестнице | m/s |
| stairDescentSpeed | HKQuantityTypeIdentifierStairDescentSpeed | Скорость спуска по лестнице | m/s |
| sixMinuteWalk | HKQuantityTypeIdentifierSixMinuteWalkTestDistance | Дистанция шестиминутной ходьбы | m |

## 8. Окружающая среда
| slug | HK-тип | Название | Ед. |
|---|---|---|---|
| environmentalAudio | HKQuantityTypeIdentifierEnvironmentalAudioExposure | Уровень окружающего шума | dB |
| headphoneAudio | HKQuantityTypeIdentifierHeadphoneAudioExposure | Воздействие звука через наушники | dB |
| timeInDaylight | HKQuantityTypeIdentifierTimeInDaylight | Время при дневном свете | min |

## 9. Дополнительные категории (при наличии)
| slug | Источник | Название | Ед. |
|---|---|---|---|
| mindfulMinutes | HKCategoryTypeIdentifierMindfulSession | Осознанность и медитация | min |
| dietaryWater | HKQuantityTypeIdentifierDietaryWater | Вода | L |
| dietaryCaffeine | HKQuantityTypeIdentifierDietaryCaffeine | Кофеин | mg |
| dietaryEnergy | HKQuantityTypeIdentifierDietaryEnergyConsumed | Питание (энергия) | kcal |
| dietaryProtein | HKQuantityTypeIdentifierDietaryProtein | Белок | g |
| dietaryCarbohydrates | HKQuantityTypeIdentifierDietaryCarbohydrates | Углеводы | g |
| dietaryFatTotal | HKQuantityTypeIdentifierDietaryFatTotal | Жиры | g |

## 10. Расчётные показатели SALUS
`Recovery Index`, `Readiness Index`, `Sleep Balance`, `Physiological Load`, `Recovery Trend`, `Baseline Stability` — формулы в `ANALYTICS_METHODOLOGY.md`; не являются медицинскими показателями и не выдаются за показатели Apple.

## 11. Явно не поддерживаемые в этой версии
ЭКГ-сигнал и классификации, AFib history, уведомления о высоком/низком пульсе как отдельный тип, нарушения дыхания, лекарства, симптомы, репродуктивное здоровье, спирометрия, мониторинг глюкозы в реальном времени, интеграции с внешними сервисами — помечаются как недоступные, если отсутствуют в архиве; фиктивных интеграций нет.
