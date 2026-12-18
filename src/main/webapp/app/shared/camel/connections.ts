import { Injectable } from '@angular/core';

@Injectable({
  providedIn: 'root',
})
export class Connections {
  driversList: Array<string> = [
    'com.mysql.jdbc.Driver',
    'oracle.jdbc.driver.OracleDriver',
    'org.postgresql.Driver',
    'com.microsoft.sqlserver.jdbc.SQLServerDriver',
    'com.ibm.db2.jcc.DB2Driver',
    'com.informix.jdbc.IfxDriver',
    'org.sqlite.JDBC',
  ];

  connectionsList: string[] = ['ActiveMQ', 'AmazonMQ', 'AMQP', 'AMQPS', 'Artemis', 'IBMMQ', 'JDBC', 'JMS', 'RabbitMQ', 'SJMS', 'SJMS2'];

  pooledList: string[] = ['true', 'false'];

  keysList = [
    {
      name: 'JDBC',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'Example jdbc:mysql://localhost/dbname',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'password ',
          valueType: 'password',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'driver',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
      ],
    },
    {
      name: 'ActiveMQ',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'Example tcp://localhost:61616',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: true,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'pooled',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
      ],
    },
    {
      name: 'AmazonMQ',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'ssl://localhost:61617',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: true,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'pooled',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
      ],
    },
    {
      name: 'AMQP',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'amqp://localhost:5672',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: false,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: false,
        },
      ],
    },
    {
      name: 'AMQPS',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'amqps://localhost:5672',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: false,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: false,
        },
      ],
    },
    {
      name: 'IBMMQ',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'Example localhost(1416)',
          isRequired: true,
        },
        {
          connectionKeyName: 'queuemanager',
          valueType: 'text',
          placeholder: 'Example QUEUE.MGR',
          isRequired: true,
        },
        {
          connectionKeyName: 'channel',
          valueType: 'text',
          placeholder: 'Example MQ.CHANNEL',
          isRequired: true,
        },
      ],
    },
    {
      name: 'JMS',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'tcp://localhost:61616',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: true,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'jmsprovider',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'pooled',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
      ],
    },
    {
      name: 'RabbitMQ',
      connectionKeys: [
        {
          connectionKeyName: 'host',
          valueType: 'text',
          placeholder: 'Example localhost',
          isRequired: true,
        },
        {
          connectionKeyName: 'port',
          valueType: 'text',
          placeholder: 'Example 5672',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'Example: guest',
          isRequired: true,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: 'Example: guest',
          isRequired: true,
        },
      ],
    },
    {
      name: 'Artemis',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'tcp://localhost:61616',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: true,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'pooled',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
          defaultValue: 'true',
        },
      ],
    },
    {
      name: 'SJMS',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'tcp://localhost:61616',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: true,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'jmsprovider',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'pooled',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
          defaultValue: 'true',
        },
      ],
    },
    {
      name: 'SJMS2',
      connectionKeys: [
        {
          connectionKeyName: 'url',
          valueType: 'text',
          placeholder: 'tcp://localhost:61616',
          isRequired: true,
        },
        {
          connectionKeyName: 'username',
          valueType: 'text',
          placeholder: 'user',
          isRequired: true,
        },
        {
          connectionKeyName: 'password',
          valueType: 'password',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'jmsprovider',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
        {
          connectionKeyName: 'pooled',
          valueType: 'list',
          placeholder: '',
          isRequired: true,
        },
      ],
    },
  ];

  getConnectionType(componentType: any) {
    if (componentType === 'activemq') {
      return 'ActiveMQ';
    } else if (componentType === 'amazonmq') {
      return 'AmazonMQ';
    } else if (componentType === 'amqp') {
      return 'AMQP';
    } else if (componentType === 'amqps') {
      return 'AMQPS';
    } else if (componentType === 'artemis') {
      return 'Artemis';
    } else if (componentType === 'ibmmq') {
      return 'IBMMQ';
    } else if (componentType === 'sql') {
      return 'JDBC';
    } else if (componentType === 'jms') {
      return 'JMS';
    } else if (componentType === 'sjms') {
      return 'SJMS';
    } else if (componentType === 'sjms2') {
      return 'SJMS2';
    } else if (componentType === 'spring-rabbitmq') {
      return 'RabbitMQ';
    } else if (componentType === 'queue' || componentType === 'queue-async') {
      return 'ActiveMQ';
    } else if (componentType === 'rabbitmq' || componentType === 'rabbitmqenrich') {
      return 'RabbitMQ';
    } else {
      return '';
    }
  }

  hasConnection(componentType: any) {
    if (componentType === 'activemq') {
      return true;
    } else if (componentType === 'amazonmq') {
      return true;
    } else if (componentType === 'amqp') {
      return true;
    } else if (componentType === 'amqps') {
      return true;
    } else if (componentType === 'artemis') {
      return true;
    } else if (componentType === 'ibmmq') {
      return true;
    } else if (componentType === 'sonicmq') {
      return true;
    } else if (componentType === 'sql') {
      return true;
    } else if (componentType === 'jms') {
      return true;
    } else if (componentType === 'sjms') {
      return true;
    } else if (componentType === 'sjms2') {
      return true;
    } else if (componentType === 'spring-rabbitmq') {
      return true;
    } else {
      return false;
    }
  }
}
