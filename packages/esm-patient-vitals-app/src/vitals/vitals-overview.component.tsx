import React, { type ChangeEvent, useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useReactToPrint } from 'react-to-print';
import { Button, ContentSwitcher, DataTableSkeleton, IconSwitch, InlineLoading } from '@carbon/react';
import { Analytics, Table, ChartLine } from '@carbon/react/icons';
import { CardHeader, EmptyState, ErrorState } from '@openmrs/esm-patient-common-lib';
import {
  AddIcon,
  PrinterIcon,
  age,
  getPatientName,
  formatDate,
  parseDate,
  useConfig,
  useLayoutType,
  useSession,
} from '@openmrs/esm-framework';
import type { ConfigObject } from '../config-schema';
import type { VitalsTableHeader, VitalsTableRow } from './types';
import { useLaunchVitalsAndBiometricsForm } from '../utils';
import { useVitalsAndBiometrics, useConceptUnits, withUnit } from '../common';
import { useCovidStigmaData, mapStigmaDataToVitalsFormat } from '../common/stigma-data.resource';
import PaginatedVitals from './paginated-vitals.component';
import PrintComponent from './print/print.component';
import VitalsChart from './vitals-chart.component';
import styles from './vitals-overview.scss';
import MultiChartSelector from '../common/stigma-data-aggregate';

interface VitalsOverviewProps {
  patientUuid: string;
  patient: fhir.Patient;
  pageSize: number;
  urlLabel: string;
  pageUrl: string;
}

const VitalsOverview: React.FC<VitalsOverviewProps> = ({
  patientUuid,
  patient,
  pageSize,
  urlLabel,
  pageUrl,
}) => {
  const { t } = useTranslation();
  const config = useConfig<ConfigObject>();
  const headerTitle = t('vitals', 'Stigma Score');
  const [chartView, setChartView] = useState(false);
  const [showStigmaChart, setShowStigmaChart] = useState(false);
  const isTablet = useLayoutType() === 'tablet';
  const [isPrinting, setIsPrinting] = useState(false);
  const contentToPrintRef = useRef(null);
  const launchVitalsBiometricsForm = useLaunchVitalsAndBiometricsForm();

  const { excludePatientIdentifierCodeTypes } = useConfig();
  const { data: vitals, error, isLoading, isValidating } = useVitalsAndBiometrics(patientUuid);
  const { data: covidStigmaData, error: stigmaError, isLoading: stigmaLoading } =
    useCovidStigmaData(patientUuid);
  const { conceptUnits } = useConceptUnits();
  const showPrintButton = config.vitals.showPrintButton && !chartView;

  const { user } = useSession();
  const userRoles = user?.roles?.map((r) => r.display?.toLowerCase()) || [];

  if (userRoles.includes('self registration')) return null;

  const patientDetails = useMemo(() => {
    const getGender = (gender: string): string => {
      switch (gender) {
        case 'male':
          return t('male', 'Male');
        case 'female':
          return t('female', 'Female');
        case 'other':
          return t('other', 'Other');
        case 'unknown':
          return t('unknown', 'Unknown');
        default:
          return gender;
      }
    };

    const identifiers =
      patient?.identifier?.filter(
        (identifier) =>
          !excludePatientIdentifierCodeTypes?.uuids.includes(
            identifier.type.coding[0].code,
          ),
      ) ?? [];

    return {
      name: patient ? getPatientName(patient) : '',
      age: age(patient?.birthDate),
      gender: getGender(patient?.gender),
      location: patient?.address?.[0].city,
      identifiers: identifiers?.length ? identifiers.map(({ value }) => value) : [],
    };
  }, [patient, t, excludePatientIdentifierCodeTypes?.uuids]);

  /* ---------------- TABLE HEADERS - UNCHANGED ---------------- */
  const tableHeaders: Array<VitalsTableHeader> = [
    {
      key: 'dateRender',
      header: 'Date\n\n(मिति)',
      style: { width: '120px', minWidth: '120px' },
      isSortable: true,
    },
    {
      key: 'temperatureRender',
      header: 'Type of Stigma\n\n(लान्छनाको प्रकार)',
      style: { width: '200px', minWidth: '200px' },
      isSortable: true,
    },
    {
      key: 'bloodPressureRender',
      header: 'Stigma Score\n\n(लान्छनाको अंक)',
      style: { width: '150px', minWidth: '150px' },
      isSortable: true,
    },
    {
      key: 'spo2Render',
      header: 'Intersectional\nStigma Score',
      style: { width: '140px', maxWidth: '140px' },
      isSortable: true,
    },
    {
      key: 'respiratoryRateRender',
      header: 'Dimension Score',
      style: { width: '300px', minWidth: '300px' },
      isSortable: true,
    },
  ];

  /* ---------------- EXISTING LOGIC – UNTOUCHED ---------------- */
  const tableRows: VitalsTableRow[] = useMemo(() => {
    if (covidStigmaData && covidStigmaData.length > 0) {
      const allStigmaRows = [
        ...mapStigmaDataToVitalsFormat(covidStigmaData, 'अपेक्षित लान्छना'),
        ...mapStigmaDataToVitalsFormat(covidStigmaData, 'व्यावहारिक लान्छना'),
        ...mapStigmaDataToVitalsFormat(covidStigmaData, 'आत्मलान्छना'),
      ];

      const sortedRows = allStigmaRows.sort(
        (a, b) => new Date(b.date).getTime() - new Date(a.date).getTime(),
      );

      return sortedRows.map((row, idx) => ({
        ...row,
        id: String(idx),
        date: row.date ?? '',
        timeRender: row.date
          ? new Date(row.date).toLocaleTimeString([], {
              hour: '2-digit',
              minute: '2-digit',
            })
          : '',
      }));
    } else if (vitals && vitals.length > 0) {
      return vitals
        .sort((a, b) => new Date(b.date).getTime() - new Date(a.date).getTime())
        .map((d, idx) => ({
          id: String(idx),
          date: d.date ?? '',
          dateRender: d.date ? new Date(d.date).toLocaleDateString() : '',
          timeRender: d.date
            ? new Date(d.date).toLocaleTimeString([], {
                hour: '2-digit',
                minute: '2-digit',
              })
            : '',
          temperatureRender: d.temperature ?? '',
          bloodPressureRender: d.bloodPressureRenderInterpretation ?? '',
          pulseRender: d.pulse ?? '',
          respiratoryRateRender: d.respiratoryRate ?? '',
          spo2Render: d.spo2 ?? '',
        }));
    }
    return [];
  }, [covidStigmaData, vitals]);

/* ---------------- ADD COLLAPSE LOGIC ---------------- */
const [expandedVisits, setExpandedVisits] = useState<Record<string, boolean>>({});

const groupedTableRows = useMemo(() => {
  if (!tableRows.length) return tableRows;

  const groups: Record<string, VitalsTableRow[]> = {};

  // Group rows by visit label
  tableRows.forEach((row) => {
    const visitLabel =
      typeof row.dateRender === 'string' ? row.dateRender.trim() : 'Unknown Visit';

    if (!groups[visitLabel]) groups[visitLabel] = [];
    groups[visitLabel].push(row);
  });

  const visitKeys = Object.keys(groups);
  const latestVisit = visitKeys[0];

  // Expand latest visit by default
  if (!Object.keys(expandedVisits).length && latestVisit) {
    setExpandedVisits({ [latestVisit]: true });
  }

  const finalRows: VitalsTableRow[] = [];

  visitKeys.forEach((visit) => {
    const isExpanded = !!expandedVisits[visit];

    // Add a header button row for all visits except latest
    if (visit !== latestVisit) {
      finalRows.push({
        id: `header-${visit}`,
        dateRender: (
          <Button
            kind="ghost"
            size="sm"
            onClick={() =>
              setExpandedVisits((prev) => ({
                ...prev,
                [visit]: !prev[visit], // toggle expand/collapse
              }))
            }
          >
            {isExpanded
              ? `Hide ${visit} (${groups[visit].length})`
              : `Show ${visit} (${groups[visit].length})`}
          </Button>
        ) as any,
        // Empty other columns
        temperatureRender: '',
        bloodPressureRender: '',
        spo2Render: '',
        respiratoryRateRender: '',
      } as VitalsTableRow);
    }

    // Push actual rows if expanded or latest visit
    if (isExpanded || visit === latestVisit) {
      finalRows.push(...groups[visit]);
    }
  });

  return finalRows;
}, [tableRows, expandedVisits]);



  /* ---------------- PRINT LOGIC ---------------- */
  const onBeforeGetContentResolve = useRef(null);

  useEffect(() => {
    if (isPrinting && onBeforeGetContentResolve.current) {
      onBeforeGetContentResolve.current();
    }
  }, [isPrinting]);

  const handlePrint = useReactToPrint({
    content: () => contentToPrintRef.current,
    documentTitle: `OpenMRS - ${patientDetails.name} - ${headerTitle}`,
  });

  /* ---------------- RENDER ---------------- */
  return (
    <>
      {(() => {
        if (isLoading || stigmaLoading) {
          return <DataTableSkeleton compact={!isTablet} zebra />;
        }

        if (error || stigmaError) {
          return (
            <ErrorState error={error || stigmaError} headerTitle={headerTitle} />
          );
        }

        if (tableRows?.length) {
          return (
            <div className={styles.widgetCard}>
              <CardHeader title={headerTitle}>
                <div className={styles.backgroundDataFetchingIndicator}>
                  {isValidating && <InlineLoading />}
                </div>
                <Button
                  kind="ghost"
                  size="sm"
                  onClick={() => setShowStigmaChart(!showStigmaChart)}
                >
                  {showStigmaChart ? 'Hide Chart' : 'Show Chart'}
                </Button>
              </CardHeader>

              {showStigmaChart && (
                <div className={styles.stigmaChartContainer}>
                  <MultiChartSelector patientUuid={patientUuid} />
                </div>
              )}

              <div ref={contentToPrintRef}>
                <PrintComponent
                  subheader={headerTitle}
                  patientDetails={patientDetails}
                />
                <PaginatedVitals
                  isPrinting={isPrinting}
                  pageSize={pageSize}
                  pageUrl={pageUrl}
                  tableHeaders={tableHeaders} // <-- completely untouched
                  tableRows={groupedTableRows} // <-- only change
                  urlLabel={urlLabel}
                />
              </div>
            </div>
          );
        }

        return (
          <div className={styles.widgetCard}>
           <CardHeader title={headerTitle} children={''} />

            <div style={{ padding: '1rem', textAlign: 'center' }}>
              {t('noStigmaMessage', 'कुनै पनि डेटा फेला परेन।')}
            </div>
          </div>
        );
      })()}
    </>
  );
};

export default VitalsOverview;
